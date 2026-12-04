import { notify } from '@/stores/uiStore';

export async function copyLink(url) {
  if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(url);
  else {
    const input = document.createElement('textarea');
    input.value = url;
    input.style.position = 'fixed';
    input.style.opacity = '0';
    document.body.append(input);
    input.select();
    const ok = document.execCommand('copy');
    input.remove();
    if (!ok) throw new Error('Couldn’t copy the link.');
  }
  notify('Link copied');
}

export const whatsappUrl = (text) => 'https://wa.me/?text=' + encodeURIComponent(text);

export async function shareLink(title, url) {
  if (!navigator.share) return copyLink(url);
  try {
    await navigator.share({ title, url });
  } catch (error) {
    if (error.name !== 'AbortError') throw error;
  }
}
