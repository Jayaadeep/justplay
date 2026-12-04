import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  ArrowDownUp,
  ArrowRight,
  ArrowUpDown,
  CalendarDays,
  Check,
  ChevronRight,
  Coins,
  Crosshair,
  MapPin,
  Minus,
  Plus,
  Shield,
} from 'lucide-react';
import { oversPresets } from '@just-play/cricket';
import { api, errorText, idOf, matchPath } from '../api';
import { TeamMark } from '../components/MatchCard';
import { ChoiceList } from '../components/PlayerLookup';
import {
  Avatar,
  Ball,
  Bat,
  Button,
  Chip,
  Empty,
  ErrorState,
  Field,
  IconButton,
  PageHeading,
  PageSkeleton,
  SelectField,
  Sheet,
  Toggle,
} from '../components/ui';
import { haptic, useDebounce, useResource } from '../hooks';
import { notify, useAuth } from '../store';
import { roleLabel, rosterName, RosterEditor, TeamForm } from './Teams';
import './matches.css';

const steps = ['Teams', 'Rules', 'Details', 'Toss', 'Lineup'];
const specialties = [
  ['opener', 'Opening batter'],
  ['nonStriker', 'Non-striker'],
  ['bowler', 'Opening bowler'],
  ['keeper', 'Wicketkeeper'],
];

export default function MatchWizard() {
  const [params] = useSearchParams();
  const matchId = params.get('setup');
  const original = useResource(matchId ? '/matches/' + matchId : null);
  if (matchId && original.pending) return <PageSkeleton />;
  if (original.error)
    return (
      <div className="page">
        <ErrorState error={original.error} retry={original.reload} />
      </div>
    );
  return <Wizard existing={original.data} />;
}

function Wizard({ existing }) {
  const user = useAuth((state) => state.user);
  const [params] = useSearchParams();
  const scheduleMode = params.get('schedule') === '1';
  const navigate = useNavigate();
  const [step, setStep] = useState(existing ? 3 : 0);
  const [teams, setTeams] = useState(existing ? [existing.teamA, existing.teamB] : [null, null]);
  const [sheet, setSheet] = useState('');
  const [slot, setSlot] = useState(0);
  const [overs, setOvers] = useState(existing?.oversPerInnings || 12);
  const [custom, setCustom] = useState(false);
  const [ballsPerOver, setBallsPerOver] = useState(existing?.ballsPerOver || 6);
  const [players, setPlayers] = useState(existing?.playersPerSide || 11);
  const [maxOvers, setMaxOvers] = useState(0);
  const [singleBatting, setSingleBatting] = useState(Boolean(existing?.singleBatting));
  const [countsForStats, setCountsForStats] = useState(
    existing ? existing.countsForStats !== false : true,
  );
  const [ball, setBall] = useState(existing?.ballType || 'tennis');
  const [publicMatch, setPublic] = useState(
    existing ? existing.visibility === 'public' : (user?.preferences.publicMatches ?? true),
  );
  const [title, setTitle] = useState(existing?.title || '');
  const [venue, setVenue] = useState(existing?.venue || '');
  const [city, setCity] = useState(existing?.city || user?.city || '');
  const [tournament, setTournament] = useState('');
  const [umpires, setUmpires] = useState(existing?.umpires || '');
  const [date, setDate] = useState(
    toLocalTime(
      existing?.scheduledAt || (scheduleMode ? new Date(Date.now() + 3600000) : undefined),
    ),
  );
  const [coordinate, setCoordinate] = useState(existing?.coordinates || null);
  const [locating, setLocating] = useState(false);
  const [toss, setToss] = useState(idOf(existing?.toss?.wonBy) || '');
  const [decision, setDecision] = useState(existing?.toss?.decision || '');
  const [spinning, setSpinning] = useState(false);
  const [selects, setSelects] = useState(
    existing?.lineup
      ? [
          existing.lineup.teamA.map((item) => item.playerId),
          existing.lineup.teamB.map((item) => item.playerId),
        ]
      : [[], []],
  );
  const [special, setSpecial] = useState(existing?.lineup || {});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const first = useResource(teams[0] ? '/teams/' + teams[0]._id : null);
  const second = useResource(teams[1] ? '/teams/' + teams[1]._id : null);
  const tournaments = useResource(step === 2 ? '/tournaments?mine=true' : null, []);
  const full = [first, second];
  const battingIndex = (toss === teams[0]?._id) === (decision === 'bat') ? 0 : 1;
  const activeSpecialties = singleBatting
    ? specialties.filter(([key]) => key === 'opener' || key === 'bowler')
    : specialties;
  const missing = [
    !teams[0] || !teams[1] ? 'Pick both teams to continue.' : '',
    '',
    venue.trim().length < 2 || !date ? 'Enter the venue, date and time.' : '',
    !toss || !decision ? 'Choose the winner and their decision.' : '',
    selects.some((items) => items.length !== players)
      ? 'Select ' + players + ' players on each side.'
      : activeSpecialties.some(([key]) => !special[key])
        ? singleBatting
          ? 'Pick the opening batter and bowler.'
          : 'Pick the openers, bowler and wicketkeeper.'
        : '',
  ][step];
  const eligible = tournaments.data.filter((item) =>
    teams.every((team) => item.teams.some((entry) => idOf(entry) === team?._id)),
  );
  const scorePath = (id) => '/score/' + id + '?start=1';

  function toggleSingleBatting(enabled) {
    setSingleBatting(enabled);
    if (enabled) setSpecial((current) => ({ opener: current.opener, bowler: current.bowler }));
  }

  function chooseTeam(team) {
    setTeams(teams.map((current, index) => (index === slot ? team : current)));
    setSelects([[], []]);
    setSpecial({});
    setToss('');
    setDecision('');
    setTournament('');
    setSheet('');
  }
  function swap() {
    setTeams([...teams].reverse());
    setSelects([...selects].reverse());
  }
  function flip() {
    if (spinning || teams.some((team) => !team)) return;
    setSpinning(true);
    haptic();
    setTimeout(() => {
      setToss(teams[crypto.getRandomValues(new Uint8Array(1))[0] % 2]._id);
      setSpecial({});
      setSpinning(false);
    }, 580);
  }
  function pickLocation() {
    if (!navigator.geolocation) return setError('This device can’t share its location.');
    setLocating(true);
    setError('');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setCoordinate({ latitude: coords.latitude, longitude: coords.longitude });
        setLocating(false);
      },
      () => {
        setError('Location is unavailable. You can still enter the venue by name.');
        setLocating(false);
      },
      { timeout: 8000 },
    );
  }
  function togglePlayer(side, id) {
    const active = selects[side].includes(id);
    if (!active && selects[side].length === players) return;
    haptic();
    setSelects(
      selects.map((items, index) =>
        index !== side ? items : active ? items.filter((item) => item !== id) : [...items, id],
      ),
    );
    if (active)
      setSpecial(Object.fromEntries(Object.entries(special).filter(([, value]) => value !== id)));
  }
  function optionsFor(key) {
    const batting = ['opener', 'nonStriker'].includes(key);
    const index = batting ? battingIndex : 1 - battingIndex;
    const other = singleBatting
      ? undefined
      : { opener: 'nonStriker', nonStriker: 'opener', bowler: 'keeper', keeper: 'bowler' }[key];
    return (full[index].data?.players || [])
      .filter((player) => selects[index].includes(player._id) && player._id !== special[other])
      .map((player) => ({
        id: player._id,
        label: rosterName(player),
        person: player.userId || player,
      }));
  }
  async function save(start) {
    if (busy) return;
    setError('');
    setBusy(start ? 'start' : 'save');
    try {
      const tossData = toss && decision ? { wonBy: toss, decision } : undefined;
      const lineup =
        start || (!missing && step === 4)
          ? {
              ...Object.fromEntries(activeSpecialties.map(([key]) => [key, special[key]])),
              teamA: selects[0],
              teamB: selects[1],
            }
          : undefined;
      let result;
      if (existing) {
        const path = '/matches/' + existing._id;
        await api(path + '/toss', { method: 'PATCH', body: tossData });
        result = await api(path + '/lineup', {
          method: 'PATCH',
          body: { ...lineup, singleBatting },
        });
      } else {
        result = await api('/matches', {
          method: 'POST',
          body: {
            teamA: teams[0]._id,
            teamB: teams[1]._id,
            oversPerInnings: overs,
            ballsPerOver,
            playersPerSide: players,
            maxOversPerBowler: maxOvers || undefined,
            singleBatting,
            countsForStats,
            ballType: ball,
            visibility: publicMatch ? 'public' : 'private',
            title,
            city,
            venue,
            umpires,
            coordinates: coordinate || undefined,
            scheduledAt: new Date(date).toISOString(),
            tournamentId: tournament || undefined,
            toss: tossData,
            lineup,
          },
        });
      }
      if (start) haptic([12, 28, 12]);
      else notify('Match scheduled');
      navigate(start ? scorePath(result._id) : matchPath(result), { replace: true });
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy('');
    }
  }
  function back() {
    setError('');
    if (step === (existing ? 3 : 0)) navigate(existing ? matchPath(existing) : '/matches');
    else setStep(step - 1);
  }

  return (
    <div className="page page-narrow wizard-page">
      <PageHeading
        title={existing ? 'Set up match' : 'Create match'}
        detail={'Step ' + (step + 1) + ' of ' + steps.length}
        back={back}
      />
      <div className="step-track" aria-label={'Step ' + (step + 1) + ' of 5'}>
        {steps.map((name, index) => (
          <span key={name} data-done={index <= step} />
        ))}
      </div>
      <motion.section
        key={step}
        initial={{ opacity: 0, x: 10 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ duration: 0.22 }}
        className="wizard-body stack-lg"
      >
        <h2>
          {
            [
              'Choose the teams',
              'Set the rules',
              'Match details',
              'Record the toss',
              'Choose the playing sides',
            ][step]
          }
        </h2>
        {step === 0 && (
          <div className="team-slots">
            {[
              { team: teams[0], index: 0, slotId: 'slot-team-a' },
              { team: teams[1], index: 1, slotId: 'slot-team-b' },
            ].map(({ team, index, slotId }) => (
              <div key={slotId} className="team-slot-wrap">
                {index === 1 && (
                  <IconButton label="Swap teams" className="swap-teams" onClick={swap}>
                    <ArrowDownUp />
                  </IconButton>
                )}
                <button
                  className="team-slot card"
                  type="button"
                  onClick={() => {
                    setSlot(index);
                    setSheet('teams');
                    haptic();
                  }}
                >
                  {team ? (
                    <TeamMark team={team} alternate={index === 1} size={65} />
                  ) : (
                    <span className="team-slot-empty">
                      <Plus size={28} />
                    </span>
                  )}
                  <span>{'Team ' + (index ? 'B' : 'A')}</span>
                  <strong>{team?.name || 'Pick a team'}</strong>
                </button>
              </div>
            ))}
          </div>
        )}
        {step === 1 && (
          <>
            <Rule label="Overs per innings">
              <div className="inline wrap">
                {oversPresets.map((value) => (
                  <Chip
                    selected={!custom && overs === value}
                    onClick={() => {
                      setOvers(value);
                      setCustom(false);
                      setMaxOvers(0);
                    }}
                    key={value}
                  >
                    {value}
                  </Chip>
                ))}
                <Chip selected={custom} onClick={() => setCustom(true)}>
                  Custom
                </Chip>
              </div>
              {custom && (
                <Stepper
                  label="Overs per innings"
                  value={overs}
                  onChange={(value) => {
                    setOvers(value);
                    setMaxOvers(0);
                  }}
                  min={1}
                  max={50}
                />
              )}
            </Rule>
            <Rule label="Balls per over">
              <Stepper
                label="Balls per over"
                value={ballsPerOver}
                min={4}
                max={8}
                onChange={setBallsPerOver}
              />
            </Rule>
            <Rule label="Players per side">
              <Stepper
                label="Players per side"
                value={players}
                onChange={(value) => {
                  setPlayers(value);
                  setSelects([[], []]);
                  setSpecial({});
                }}
                min={2}
                max={11}
              />
            </Rule>
            <Rule label="Ball type">
              <div className="inline wrap">
                {['tennis', 'leather', 'other'].map((item) => (
                  <Chip key={item} selected={ball === item} onClick={() => setBall(item)}>
                    {roleLabel(item)}
                  </Chip>
                ))}
              </div>
            </Rule>
            <Rule label="Maximum overs per bowler">
              <Stepper
                label="Maximum overs per bowler"
                value={maxOvers || Math.ceil(overs / 5)}
                min={1}
                max={overs}
                onChange={setMaxOvers}
              />
            </Rule>
            <Rule label="Single batting">
              <div className="inline wrap">
                <Chip selected={!singleBatting} onClick={() => toggleSingleBatting(false)}>
                  Standard
                </Chip>
                <Chip selected={singleBatting} onClick={() => toggleSingleBatting(true)}>
                  Single batting
                </Chip>
              </div>
              {singleBatting && (
                <p className="caption">
                  One batter bats until out. Bowler changes after every over and on a wicket, with
                  no wicketkeeper.
                </p>
              )}
            </Rule>
            <div className="card panel stack-sm">
              <Toggle
                label="Public match"
                description={
                  publicMatch
                    ? 'Anyone can find and watch the match'
                    : 'Only people with the private link can watch'
                }
                checked={publicMatch}
                onChange={setPublic}
              />
              <Toggle
                label="Count for stats and leaderboards"
                description={
                  countsForStats
                    ? 'Player runs and wickets enter rankings when completed'
                    : 'Friendly match only — excluded from leaderboards'
                }
                checked={countsForStats}
                onChange={setCountsForStats}
              />
            </div>
          </>
        )}
        {step === 2 && (
          <div className="stack">
            <Field
              label="Match title (optional)"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              maxLength={90}
            />
            <Field
              label="Date and time"
              type="datetime-local"
              required
              value={date}
              onChange={(event) => setDate(event.target.value)}
              end={<CalendarDays size={18} />}
            />
            <Field
              label="Venue"
              required
              value={venue}
              onChange={(event) => setVenue(event.target.value)}
              maxLength={140}
              end={<MapPin size={18} />}
            />
            <Field
              label="City"
              value={city}
              onChange={(event) => setCity(event.target.value)}
              maxLength={80}
            />
            <Button variant="ghost" busy={locating} onClick={pickLocation}>
              <Crosshair size={19} /> {coordinate ? 'Update map pin' : 'Use my location'}
            </Button>
            {coordinate && (
              <span className="caption text-green">
                Pin saved · {coordinate.latitude.toFixed(4)}, {coordinate.longitude.toFixed(4)}
              </span>
            )}
            <Field
              label="Umpires (optional)"
              value={umpires}
              onChange={(event) => setUmpires(event.target.value)}
              maxLength={120}
            />
            {eligible.length > 0 && (
              <SelectField
                label="Tournament (optional)"
                value={tournament}
                onChange={(event) => setTournament(event.target.value)}
              >
                <option value="">Standalone match</option>
                {eligible.map((item) => (
                  <option key={item._id} value={item._id}>
                    {item.name}
                  </option>
                ))}
              </SelectField>
            )}
          </div>
        )}
        {step === 3 && (
          <div className="stack">
            <div className="toss-display card">
              <motion.div
                className="toss-coin"
                animate={spinning ? { rotateY: 1080, y: [0, -30, 0] } : { rotateY: 0 }}
                transition={{ duration: spinning ? 0.56 : 0 }}
              >
                <Coins size={40} />
              </motion.div>
              <Button variant="secondary" onClick={flip} disabled={spinning}>
                {spinning ? 'Flipping…' : 'Flip coin'}
              </Button>
            </div>
            <Rule label="Who won the toss?">
              <div className="inline wrap">
                {teams.map(
                  (team) =>
                    team && (
                      <Chip
                        key={team._id}
                        selected={toss === team._id}
                        onClick={() => {
                          setToss(team._id);
                          setSpecial({});
                        }}
                      >
                        {team.name}
                      </Chip>
                    ),
                )}
              </div>
            </Rule>
            <Rule label="What did they choose?">
              <div className="setup-roles">
                <Button
                  variant="secondary"
                  className={'role-card ' + (decision === 'bat' ? 'selected' : '')}
                  onClick={() => {
                    setDecision('bat');
                    setSpecial({});
                  }}
                >
                  <Bat /> Bat first
                </Button>
                <Button
                  variant="secondary"
                  className={'role-card ' + (decision === 'bowl' ? 'selected' : '')}
                  onClick={() => {
                    setDecision('bowl');
                    setSpecial({});
                  }}
                >
                  <Ball /> Bowl first
                </Button>
              </div>
            </Rule>
          </div>
        )}
        {step === 4 && (
          <>
            {full.map((resource, index) => (
              <section className="card panel lineup-list" key={teams[index]._id}>
                <div className="spread">
                  <div className="inline">
                    <TeamMark team={teams[index]} alternate={index === 1} />
                    <div>
                      <strong>{teams[index].name}</strong>
                      <p className="caption">
                        {index === battingIndex ? 'Batting first' : 'Fielding first'}
                      </p>
                    </div>
                  </div>
                  <Chip selected={selects[index].length === players}>
                    {selects[index].length} of {players}
                  </Chip>
                </div>
                {resource.pending ? (
                  <PageSkeleton />
                ) : resource.error ? (
                  <ErrorState error={resource.error} retry={resource.reload} />
                ) : (
                  <>
                    {resource.data?.players?.map((player) => (
                      <label key={player._id} className="list-row lineup-row">
                        <Avatar person={player.userId || player} size={34} />
                        <span className="list-row-text">
                          <strong>{rosterName(player)}</strong>
                          <small>{roleLabel(player.role)}</small>
                        </span>
                        <input
                          type="checkbox"
                          checked={selects[index].includes(player._id)}
                          onChange={() => togglePlayer(index, player._id)}
                        />
                        <span aria-hidden="true">
                          <Check size={15} />
                        </span>
                      </label>
                    ))}
                    {teams[index].createdBy === user._id && (
                      <Button
                        variant="ghost"
                        onClick={() => {
                          setSlot(index);
                          setSheet('roster');
                        }}
                      >
                        <Plus size={18} /> Edit roster
                      </Button>
                    )}
                    {(resource.data?.players.length ?? 0) < players && (
                      <p className="caption">
                        This roster needs {players} players for these match rules.
                      </p>
                    )}
                  </>
                )}
              </section>
            ))}
            <section className="card panel">
              <Toggle
                label="Single batting"
                description="One batter bats until out · bowler changes after one over & on wicket · no wicketkeeper"
                checked={singleBatting}
                onChange={toggleSingleBatting}
              />
            </section>
            <section className="card panel stack-sm">
              <h3>Opening players</h3>
              {activeSpecialties.map(([key, label]) => (
                <button key={key} type="button" className="list-row" onClick={() => setSheet(key)}>
                  <span className="list-row-text">
                    <strong>{label}</strong>
                    <small>
                      {optionsFor(key).find((player) => player.id === special[key])?.label ||
                        'Pick a player'}
                    </small>
                  </span>
                  <ChevronRight size={18} />
                </button>
              ))}
            </section>
          </>
        )}
      </motion.section>
      <div className="wizard-footer">
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <p className="caption" aria-live="polite">
          {missing || (step === 4 ? 'The match will go live when you start scoring.' : ' ')}
        </p>
        <Button
          className="button-block"
          busy={busy === (scheduleMode && step === 2 ? 'save' : 'start')}
          disabled={Boolean(missing) || Boolean(busy) || spinning}
          onClick={() => (step === 4 ? save(true) : (setError(''), setStep(step + 1)))}
        >
          {step === 4 ? 'Start scoring' : 'Next'} <ArrowRight size={18} />
        </Button>
        {!existing && ((scheduleMode && step >= 2 && !missing) || step >= 3) && (
          <Button
            className="button-block"
            variant="ghost"
            busy={busy === 'save'}
            disabled={Boolean(busy)}
            onClick={() => save(false)}
          >
            {scheduleMode ? 'Schedule match' : 'Save for later'}
          </Button>
        )}
      </div>
      {sheet && (
        <Sheet
          onClose={() => setSheet('')}
          title={
            sheet === 'teams'
              ? 'Choose a team'
              : sheet === 'new'
                ? 'Create team'
                : sheet === 'roster'
                  ? teams[slot].name + ' roster'
                  : specialties.find(([key]) => key === sheet)?.[1]
          }
        >
          {sheet === 'teams' && (
            <TeamPicker
              exclude={teams[1 - slot]?._id}
              choose={chooseTeam}
              create={() => setSheet('new')}
            />
          )}
          {sheet === 'new' && <TeamForm onSaved={chooseTeam} />}
          {sheet === 'roster' &&
            (full[slot].data ? (
              <RosterEditor
                team={full[slot].data}
                onUpdate={(data) => {
                  full[slot].setData(data);
                  setSelects(
                    selects.map((items, index) =>
                      index === slot
                        ? items.filter((id) => data.players.some((player) => player._id === id))
                        : items,
                    ),
                  );
                }}
              />
            ) : full[slot].error ? (
              <ErrorState error={full[slot].error} retry={full[slot].reload} />
            ) : (
              <PageSkeleton />
            ))}
          {specialties.some(([key]) => key === sheet) && (
            <div className="stack-sm">
              <ChoiceList
                items={optionsFor(sheet)}
                selected={special[sheet]}
                onPick={(id) => {
                  setSpecial({ ...special, [sheet]: id });
                  setSheet('');
                }}
              />
            </div>
          )}
        </Sheet>
      )}
    </div>
  );
}

function Rule({ label, children }) {
  return (
    <div className="stack-sm">
      <h3>{label}</h3>
      {children}
    </div>
  );
}

function Stepper({ label, value, min, max, onChange }) {
  return (
    <div className="stepper" role="group" aria-label={label}>
      <IconButton
        label={'Decrease ' + label.toLowerCase()}
        disabled={value === min}
        onClick={() => onChange(value - 1)}
      >
        <Minus size={19} />
      </IconButton>
      <output aria-label={label}>{value}</output>
      <IconButton
        label={'Increase ' + label.toLowerCase()}
        disabled={value === max}
        onClick={() => onChange(value + 1)}
      >
        <Plus size={19} />
      </IconButton>
    </div>
  );
}

function TeamPicker({ exclude, choose, create }) {
  const [query, setQuery] = useState('');
  const value = useDebounce(query.trim());
  const resource = useResource('/teams?limit=50&q=' + encodeURIComponent(value), []);
  const teams = resource.data.filter((team) => team._id !== exclude);
  return (
    <div className="stack">
      <Field
        label="Search teams"
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <Button className="button-block" variant="secondary" onClick={create}>
        <Plus size={19} /> Create new team
      </Button>
      {resource.pending ? (
        <PageSkeleton />
      ) : resource.error ? (
        <ErrorState error={resource.error} retry={resource.reload} />
      ) : teams.length ? (
        teams.map((team) => (
          <button className="list-row" type="button" key={team._id} onClick={() => choose(team)}>
            <TeamMark team={team} />
            <span className="list-row-text">
              <strong>{team.name}</strong>
              <small>
                {team.city} · {team.rosterSize} players
              </small>
            </span>
            <ArrowUpDown size={16} />
          </button>
        ))
      ) : (
        <Empty icon={Shield} title="No teams found" />
      )}
    </div>
  );
}

function toLocalTime(value) {
  const now = value ? new Date(value) : new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
