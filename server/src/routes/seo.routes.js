import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Router } from 'express';
import { config, isProduction, root } from '../config/env.js';
import { Match } from '../models/match.model.js';
import { Moment } from '../models/moment.model.js';
import { renderBrandOgPng, renderMatchOgPng } from '../services/ogImage.service.js';
import { notFound } from '../utils/httpError.js';
import { id } from '../utils/validators.js';

const noop = (_req, _res, next) => next();

const crawlerAgent =
  /facebookexternalhit|twitterbot|whatsapp|slackbot|discordbot|telegrambot|linkedinbot|googlebot|bingbot|applebot|embedly|pinterest|vkshare/i;

export function escapeHtml(value = '') {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function absUrl(pathOrUrl) {
  return new URL(pathOrUrl || '/', config.publicOrigin).href;
}

const defaultImage = absUrl('/og-default.png');
const defaultMeta = {
  title: 'Just Play · Local cricket',
  description: 'Score your local cricket matches live and share the moments worth a replay.',
  image: defaultImage,
};

function readTemplateHtml() {
  const indexHtmlPath = join(root, 'client/dist', 'index.html');
  return existsSync(indexHtmlPath) ? readFileSync(indexHtmlPath, 'utf8') : '';
}

export function renderMetaHtml(
  { title, description, image = defaultImage, url } = {},
  templateHtml = readTemplateHtml(),
) {
  const safeTitle = escapeHtml(title || defaultMeta.title);
  const safeDesc = escapeHtml(description || defaultMeta.description);
  const safeImg = escapeHtml(absUrl(image || defaultImage));
  const safeUrl = escapeHtml(url || config.publicOrigin);
  if (templateHtml) {
    let html = templateHtml
      .replace(/<title>[^<]*<\/title>/i, `<title>${safeTitle}</title>`)
      .replace(
        /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
        `<meta name="description" content="${safeDesc}" />`,
      )
      .replace(
        /<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/i,
        `<meta property="og:url" content="${safeUrl}" />`,
      )
      .replace(
        /<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i,
        `<meta property="og:title" content="${safeTitle}" />`,
      )
      .replace(
        /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i,
        `<meta property="og:description" content="${safeDesc}" />`,
      )
      .replace(
        /<meta\s+property="og:image"\s+content="[^"]*"\s*\/?>/i,
        `<meta property="og:image" content="${safeImg}" />`,
      )
      .replace(
        /<meta\s+name="twitter:title"\s+content="[^"]*"\s*\/?>/i,
        `<meta name="twitter:title" content="${safeTitle}" />`,
      )
      .replace(
        /<meta\s+name="twitter:description"\s+content="[^"]*"\s*\/?>/i,
        `<meta name="twitter:description" content="${safeDesc}" />`,
      )
      .replace(
        /<meta\s+name="twitter:image"\s+content="[^"]*"\s*\/?>/i,
        `<meta name="twitter:image" content="${safeImg}" />`,
      );
    if (!/property="og:url"/i.test(html)) {
      html = html.replace(
        '</head>',
        `  <meta property="og:url" content="${safeUrl}" />\n  </head>`,
      );
    }
    return html;
  }
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>${safeTitle}</title>
    <meta name="description" content="${safeDesc}" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="Just Play" />
    <meta property="og:url" content="${safeUrl}" />
    <meta property="og:title" content="${safeTitle}" />
    <meta property="og:description" content="${safeDesc}" />
    <meta property="og:image" content="${safeImg}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${safeTitle}" />
    <meta name="twitter:description" content="${safeDesc}" />
    <meta name="twitter:image" content="${safeImg}" />
  </head>
  <body></body>
</html>`;
}

export function seoRouter({ limiters = {} } = {}) {
  const router = Router();
  const templateHtml = readTemplateHtml();
  const shouldServeMeta = (req) =>
    Boolean(
      crawlerAgent.test(req.get('user-agent') || '') ||
      (isProduction && templateHtml && req.accepts('html')),
    );

  router.get('/api/v1/matches/:id/og.png', limiters.globalApi || noop, async (req, res) => {
    const parsed = id.safeParse(req.params.id);
    if (!parsed.success) return notFound('We couldn’t find that match.');
    const match = await Match.findOne({ _id: parsed.data, visibility: 'public' })
      .populate('teamA teamB', 'name shortName')
      .select(
        'title teamA teamB venue city oversPerInnings ballsPerOver status innings result revision',
      )
      .lean();
    if (!match) return notFound('We couldn’t find that match.');
    res.type('png').set('Cache-Control', 'public, max-age=60').send(renderMatchOgPng(match));
  });

  router.get('/og-default.png', (_req, res) => {
    res.type('png').set('Cache-Control', 'public, max-age=86400').send(renderBrandOgPng());
  });

  router.get('/match/:id', async (req, res, next) => {
    if (!shouldServeMeta(req)) return next();
    const parsed = id.safeParse(req.params.id);
    const url = new URL('/match/' + encodeURIComponent(req.params.id), config.publicOrigin).href;
    let meta = { ...defaultMeta, url };
    if (parsed.success) {
      const match = await Match.findOne({ _id: parsed.data, visibility: 'public' })
        .populate('teamA teamB', 'name shortName')
        .select('title teamA teamB venue city oversPerInnings status innings')
        .lean();
      if (match) {
        const matchup =
          match.title ||
          `${match.teamA?.shortName || match.teamA?.name || 'Team A'} vs ${match.teamB?.shortName || match.teamB?.name || 'Team B'}`;
        const latestInnings = match.innings?.at(-1);
        const scorePart = latestInnings ? ` · ${latestInnings.runs}/${latestInnings.wickets}` : '';
        meta = {
          title: `${matchup} · Just Play`,
          description: `${match.oversPerInnings} overs at ${match.venue}${match.city ? ', ' + match.city : ''}${scorePart}`,
          image: absUrl('/api/v1/matches/' + match._id + '/og.png'),
          url,
        };
      }
    }
    res.type('html').send(renderMetaHtml(meta, templateHtml));
  });

  router.get('/moment/:id', async (req, res, next) => {
    if (!shouldServeMeta(req)) return next();
    const parsed = id.safeParse(req.params.id);
    const url = new URL('/moment/' + encodeURIComponent(req.params.id), config.publicOrigin).href;
    let meta = { ...defaultMeta, url };
    if (parsed.success) {
      const moment = await Moment.findOne({
        _id: parsed.data,
        isHidden: { $ne: true },
        matchVisibility: { $ne: 'private' },
      })
        .populate('userId', 'name')
        .select('caption thumbnailUrl userId')
        .lean();
      if (moment) {
        meta = {
          title: `${moment.userId?.name ? moment.userId.name + ' · ' : ''}Cricket Moment · Just Play`,
          description: moment.caption || 'Watch this cricket highlight on Just Play.',
          image: moment.thumbnailUrl ? absUrl(moment.thumbnailUrl) : defaultImage,
          url,
        };
      }
    }
    res.type('html').send(renderMetaHtml(meta, templateHtml));
  });

  return router;
}
