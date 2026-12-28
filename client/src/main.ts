import { localName, t, tServer } from './i18n.ts';
import './style.css';
import { ChatOverlay, type ChatLine } from './chat.ts';
import { BOT_LEVELS, BOT_NAMES, MAX_NAME_LENGTH, MODE_NAMES, PLAYER_COLORS, TEAM_NAMES, colorById, teamName } from './constants.ts';
import { Connection, type ConnectionStatus } from './connection.ts';
import { $, h } from './dom.ts';
import { GameScreen } from './game.ts';
import { infoButton } from './infodialog.ts';
import { installGlobalKeys, settingsButton } from './settingsdialog.ts';
import { easterEgg } from './sound.ts';
import { renderGone, renderKicked, renderPasswordGate, renderServerGate, sessionUrl, startHome } from './home.ts';
import { loadMapInto } from './mapview.ts';
import { beamerButton, beamerCorner, beamerStart, isBeamer, renderBeamerLobby } from './beamer.ts';
import type { BotLevel, Gate, GameView, LobbyState, SaveInfo, ServerMessage, SessionInfo, Variant, VictoryMode } from './protocol.ts';

/** Session aus der Adresse /s/<id>; leer = Startseite mit allen Sessions. */
const sessionId = /^\/s\/([a-z0-9]{1,32})\/?$/.exec(location.pathname)?.[1] ?? '';

const state = {
  playerId: '',
  name: '',
  lobby: null as LobbyState | null,
  saves: [] as SaveInfo[],
  notice: '',
  status: 'verbinde' as ConnectionStatus,
  error: '',
  chat: [] as ChatLine[],
  chatTotal: 0,
  shownMapId: '',
  game: null as GameView | null,
  deadline: 0,
  gate: null as Gate | null,
  noBlitz: false,
  session: null as SessionInfo | null,
  denied: null as { reason: 'server' | 'missing' | 'password' | 'closed' | 'kicked'; message?: string } | null,
};

let screen: GameScreen | null = null;
let chat: ChatOverlay | null = null;

const conn = new Connection(
  sessionId,
  handleMessage,
  (status) => {
    state.status = status;
    renderStatus();
  },
  isBeamer,
);

function handleMessage(msg: ServerMessage): void {
  switch (msg.t) {
    case 'welcome':
      state.playerId = msg.playerId;
      state.name = msg.name;
      state.session = msg.session;
      state.denied = null;
      break;
    case 'denied':
      state.denied = { reason: msg.reason, message: msg.message };
      state.game = null;
      break;
    case 'lobby':
      state.lobby = msg.state;
      if (!msg.state.inGame) state.saves = msg.saves ?? [];
      state.name = findName(msg.state) ?? state.name;
      state.error = '';
      break;
    case 'chat':
      state.chat.push(msg);
      state.chatTotal++;
      if (state.chat.length > 200) state.chat.shift();
      break;
    case 'notice':
      if (msg.kind === 'paused') state.notice = t('Die Partie ist unterbrochen und gespeichert. Der Gastgeber setzt sie unter „Gespeicherte Partien“ fort, auch nach einem Neustart des Servers.');
      break;
    case 'easterEgg':
      void easterEgg(msg.name);
      return;
    case 'error':
      state.error = tServer(msg.message);
      if (screen) {
        screen.showError(tServer(msg.message));
        return;
      }
      break;
    case 'game':
      state.game = msg.view;
      if (msg.view) state.notice = '';
      state.deadline = msg.deadline;
      state.gate = msg.gate ?? null;
      state.noBlitz = !!msg.noBlitz;
      break;
  }
  render();
}

function findName(lobby: LobbyState): string | undefined {
  return (
    lobby.seats.find((s) => s?.playerId === state.playerId)?.name ??
    lobby.spectators.find((s) => s.playerId === state.playerId)?.name
  );
}

function renderStatus(): void {
  const el = $('#status');
  el.textContent = { verbinde: t('Verbinde …'), verbunden: t('Verbunden'), getrennt: t('Verbindung getrennt') }[state.status];
  el.dataset.status = state.status;
}

function renderSessionChip(): void {
  const el = $('#session');
  const s = state.session;
  el.hidden = !s;
  if (!s) return;
  el.replaceChildren(
    h('span', { class: 'session-chip-name' }, s.locked ? '🔒 ' : '', s.name),
    h(
      'button',
      {
        type: 'button',
        class: 'text session-copy',
        title: t('Link zur Session kopieren'),
        onclick: (e: Event) => {
          const btn = e.currentTarget as HTMLButtonElement;
          void navigator.clipboard?.writeText(sessionUrl(s.id)).then(() => {
            btn.textContent = t('Kopiert');
            setTimeout(() => (btn.textContent = `/s/${s.id}`), 1500);
          });
        },
      },
      `/s/${s.id}`,
    ),
    isBeamer ? '' : beamerButton(s.id),
  );
}

function render(): void {
  renderStatus();
  renderSessionChip();
  const main = $('#app');
  if (state.denied) {
    chat?.setVisible(false);
    if (screen) {
      screen.destroy();
      screen = null;
    }
    const retry = () => {
      state.denied = null;
      render();
      conn.connect();
    };
    if (state.denied.reason === 'server') {
      renderServerGate(main, retry);
    } else if (state.denied.reason === 'password') {
      renderPasswordGate(main, sessionId, retry);
    } else if (state.denied.reason === 'kicked') {
      renderKicked(main, tServer(state.denied.message ?? ''), retry);
    } else {
      renderGone(main, state.denied.message ? tServer(state.denied.message) : t('Diese Session gibt es nicht mehr. Leere Sessions verschwinden nach einer Weile.'));
    }
    return;
  }
  if (isBeamer) {
    renderBeamer(main);
    return;
  }
  renderChatOverlay();
  if (state.game) {
    if (!screen) screen = new GameScreen(main, conn, () => state.playerId);
    if (state.lobby) screen.setLobby(state.lobby);
    screen.update(state.game, state.deadline, state.gate, state.noBlitz);
    return;
  }
  if (screen) {
    screen.destroy();
    screen = null;
    state.shownMapId = '';
    main.replaceChildren();
  }
  if (!state.lobby) {
    main.replaceChildren(h('p', { class: 'hint' }, t('Warte auf den Server …')));
    return;
  }
  if (!state.name) {
    main.replaceChildren(renderJoin());
    return;
  }
  if (!main.querySelector('.lobby')) main.replaceChildren(renderLobbyFrame());
  renderSeats(state.lobby);
  renderControls(state.lobby);
  renderVariant(state.lobby);
  renderSaves(state.lobby);
  void renderMap(state.lobby);
}

/** Beamer: Partie als Zuschauer in groß, vorher wer beitritt und welche Karte. */
function renderBeamer(main: HTMLElement): void {
  if (state.game) {
    if (!screen) screen = new GameScreen(main, conn, () => state.playerId, true);
    if (state.lobby) screen.setLobby(state.lobby);
    screen.update(state.game, state.deadline, state.gate, state.noBlitz);
    return;
  }
  if (screen) {
    screen.destroy();
    screen = null;
    main.replaceChildren();
  }
  renderBeamerLobby(main, state.lobby, state.session);
}

/** Gespeicherte Partien: Der Gastgeber setzt eine fort oder löscht sie. */
function renderSaves(lobby: LobbyState): void {
  const box = $('#saves');
  const isHost = lobby.hostId === state.playerId;
  const notice = state.notice ? h('p', { class: 'notice' }, state.notice) : '';
  if (state.saves.length === 0) {
    box.replaceChildren(notice);
    return;
  }
  const when = (ms: number) => new Date(ms).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
  const phases: Record<string, string> = { placement: t('Startarmeen verteilen'), reinforce: t('Verstärken'), planning: t('Planung'), move: t('Truppen verschieben') };
  const mapName = (s: SaveInfo) => {
    const m = lobby.maps.find((x) => x.id === s.mapId);
    return m ? localName(m) : s.mapName;
  };
  box.replaceChildren(
    notice,
    h('h2', {}, t('Gespeicherte Partien')),
    h(
      'ul',
      { class: 'saves' },
      ...state.saves.map((s) => {
        const mode = MODE_NAMES[s.variant.mode] ?? s.variant.mode;
        return h(
          'li',
          { class: `save${s.running ? ' running' : ''}` },
          h(
            'div',
            { class: 'save-head' },
            h('b', {}, s.session),
            h('span', { class: 'save-when' }, when(s.saved)),
          ),
          h('div', { class: 'save-meta' }, t('{map} · Runde {round}, {phase} · {mode}', { map: mapName(s), round: s.round, phase: phases[s.phase] ?? s.phase, mode: s.variant.teams ? `${mode}, ${t('in Teams')}` : mode })),
          h(
            'div',
            { class: 'save-players' },
            ...s.players.map((p) => {
              const c = colorById(p.color);
              return h('span', { class: `save-player${p.eliminated ? ' out' : ''}`, style: `--player: ${c?.hex ?? '#888'}`, title: p.bot ? t('KI-Gegner: {level}', { level: BOT_NAMES[p.bot] }) : p.name }, p.name);
            }),
          ),
          s.running
            ? h('p', { class: 'hint' }, t('Läuft gerade in einer Session.'))
            : isHost
              ? h(
                  'div',
                  { class: 'row' },
                  h('button', { class: 'primary', onclick: () => conn.send({ t: 'resumeGame', saveId: s.id }) }, t('Fortsetzen')),
                  h(
                    'button',
                    {
                      class: 'text',
                      onclick: () => {
                        if (window.confirm(t('Spielstand „{name}“ (Runde {round}) löschen?', { name: s.session, round: s.round }))) conn.send({ t: 'deleteSave', saveId: s.id });
                      },
                    },
                    t('Löschen'),
                  ),
                )
              : '',
        );
      }),
    ),
    h('p', { class: 'hint' }, isHost ? t('Beim Fortsetzen übernehmen die Feldherren der Partie die Plätze. Wer hier mit demselben Namen sitzt, ist sofort wieder dabei, die anderen holen sich ihren Platz mit ihrem Namen zurück.') : t('Der Gastgeber kann eine gespeicherte Partie fortsetzen.')),
  );
}

function renderJoin(): HTMLElement {
  const input = h('input', {
    type: 'text',
    maxlength: String(MAX_NAME_LENGTH),
    placeholder: t('Dein Name'),
    autofocus: true,
    'aria-label': t('Name'),
  });
  const submit = (e: Event) => {
    e.preventDefault();
    conn.send({ t: 'join', name: input.value });
  };
  return h(
    'section',
    { class: 'join panel' },
    h('h2', {}, t('Dem Feldherrentisch beitreten')),
    h('form', { onsubmit: submit }, input, h('button', { type: 'submit' }, t('Beitreten'))),
    state.lobby?.seats.some((s) => s && !s.connected) ? h('p', { class: 'hint' }, t('Warst du schon dabei? Mit demselben Namen bekommst du deinen Platz zurück.')) : '',
    state.error && h('p', { class: 'error' }, state.error),
  );
}

function renderLobbyFrame(): HTMLElement {
  return h(
    'div',
    { class: 'lobby' },
    h('section', { class: 'panel seats-panel' }, h('h2', {}, t('Plätze')), h('ol', { id: 'seats', class: 'seats' }), h('div', { id: 'spectators' })),
    h(
      'section',
      { class: 'panel map-panel' },
      h('div', { class: 'map-head' }, h('h2', { id: 'map-title' }, t('Karte')), h('div', { id: 'map-select' })),
      h('div', { id: 'map', class: 'map' }),
      h('div', { id: 'saves' }),
    ),
    h(
      'section',
      { class: 'panel side-panel' },
      h('h2', {}, t('Deine Armee')),
      h('div', { id: 'controls' }),
      h('h2', {}, t('Spielvariante')),
      h('div', { id: 'variant' }),
      h('p', { id: 'error', class: 'error' }),
    ),
  );
}

/** Auswahl einer KI-Stufe */
function botSelect(value: BotLevel | '', label: string, onchange: (level: BotLevel) => void, placeholder?: string): HTMLSelectElement {
  const select = h(
    'select',
    { class: 'bot-select', 'aria-label': label, title: label, onchange: (e: Event) => onchange((e.target as HTMLSelectElement).value as BotLevel) },
    placeholder ? h('option', { value: '', disabled: true }, placeholder) : null,
    ...BOT_LEVELS.map((l) => h('option', { value: l }, BOT_NAMES[l])),
  );
  select.value = value;
  return select;
}

/** Gastgeber: Mitspieler nach Rückfrage aus der Lobby entfernen */
function kickButton(playerId: string, name: string): HTMLElement {
  const label = t('{what} entfernen', { what: name });
  return h(
    'button',
    {
      class: 'icon-btn',
      title: label,
      'aria-label': label,
      onclick: () => {
        if (window.confirm(t('{name} aus der Lobby entfernen? Der Platz wird frei, ein neuer Beitritt bleibt möglich.', { name }))) conn.send({ t: 'kick', playerId });
      },
    },
    '✕',
  );
}

function renderSeats(lobby: LobbyState): void {
  const mySeat = lobby.seats.findIndex((s) => s?.playerId === state.playerId);
  const isHost = lobby.hostId === state.playerId;
  $('#seats').replaceChildren(
    ...lobby.seats.map((seat, i) => {
      if (!seat) {
        return h(
          'li',
          { class: 'seat free' },
          h('span', { class: 'seat-no' }, String(i + 1)),
          h('span', { class: 'seat-name' }, t('frei')),
          h(
            'span',
            { class: 'seat-actions' },
            isHost && lobby.allowed.bots ? botSelect('', t('KI-Gegner auf diesen Platz setzen'), (level) => conn.send({ t: 'bot', action: 'add', seat: i, level }), t('+ KI')) : '',
            h('button', { onclick: () => conn.send({ t: 'takeSeat', seat: i }) }, mySeat >= 0 ? t('Wechseln') : t('Platz nehmen')),
          ),
        );
      }
      const color = colorById(seat.color);
      if (seat.bot) {
        const level = seat.bot;
        const teamSelect = () => {
          const select = h(
            'select',
            { class: 'bot-select', 'aria-label': t('Team'), onchange: (e: Event) => conn.send({ t: 'bot', action: 'team', playerId: seat.playerId, team: Number((e.target as HTMLSelectElement).value) }) },
            ...TEAM_NAMES.slice(1).map((name, k) => h('option', { value: String(k + 1) }, name)),
          );
          select.value = String(seat.team);
          return select;
        };
        return h(
          'li',
          { class: 'seat bot', style: `--player: ${color?.hex ?? '#888'}` },
          h('span', { class: 'seat-no' }, String(i + 1)),
          h('span', { class: 'crest', title: `${color?.name} (${color?.crest})` }, color?.crest.slice(0, 1) ?? '?'),
          h('span', { class: 'seat-name' }, seat.name, h('span', { class: 'seat-team' }, isHost ? t('KI-Gegner') : t('KI · {level}', { level: BOT_NAMES[level] }), lobby.variant.teams && !isHost ? ` · ${teamName(seat.team)}` : '')),
          isHost
            ? h(
                'span',
                { class: 'seat-actions' },
                lobby.variant.teams ? teamSelect() : '',
                botSelect(level, t('KI-Stufe'), (l) => conn.send({ t: 'bot', action: 'level', playerId: seat.playerId, level: l })),
                h('button', { class: 'icon-btn', title: t('KI-Gegner entfernen'), 'aria-label': t('KI-Gegner entfernen'), onclick: () => conn.send({ t: 'bot', action: 'remove', playerId: seat.playerId }) }, '✕'),
              )
            : h('span', { class: 'seat-state' }, t('bereit')),
        );
      }
      return h(
        'li',
        { class: `seat${seat.playerId === state.playerId ? ' mine' : ''}`, style: `--player: ${color?.hex ?? '#888'}` },
        h('span', { class: 'seat-no' }, String(i + 1)),
        h('span', { class: 'crest', title: `${color?.name} (${color?.crest})` }, color?.crest.slice(0, 1) ?? '?'),
        h('span', { class: 'seat-name' }, seat.name, seat.playerId === lobby.hostId ? t(' (Gastgeber)') : '', lobby.variant.teams ? h('span', { class: 'seat-team' }, teamName(seat.team)) : null),
        h('span', { class: 'seat-state' }, !seat.connected ? t('getrennt') : seat.ready ? t('bereit') : t('wählt …')),
        isHost && seat.playerId !== state.playerId ? kickButton(seat.playerId, seat.name) : null,
      );
    }),
  );
  const spectators = lobby.spectators;
  $('#spectators').replaceChildren(
    spectators.length > 0 ? h('p', { class: 'hint' }, t('Zuschauer: '), spectators.map((s) => s.name).join(', ')) : '',
  );
}

function renderControls(lobby: LobbyState): void {
  const seat = lobby.seats.find((s) => s?.playerId === state.playerId);
  const controls = $('#controls');
  if (!seat) {
    controls.replaceChildren(h('p', { class: 'hint' }, t('Du bist als {name} dabei. Wähle links einen freien Platz.', { name: state.name })));
  } else {
    const taken = new Set(lobby.seats.filter((s) => s && s.playerId !== state.playerId).map((s) => s!.color));
    controls.replaceChildren(
      h(
        'div',
        { class: 'colors', role: 'radiogroup', 'aria-label': t('Farbe') },
        ...PLAYER_COLORS.map((c) =>
          h(
            'button',
            {
              class: `color${c.id === seat.color ? ' chosen' : ''}`,
              style: `--player: ${c.hex}`,
              title: `${c.name} (${c.crest})`,
              'aria-label': t('{color}, Wappen {crest}', { color: c.name, crest: c.crest }),
              disabled: taken.has(c.id),
              onclick: () => conn.send({ t: 'setColor', color: c.id }),
            },
            c.crest.slice(0, 1),
          ),
        ),
      ),
      lobby.variant.teams
        ? h(
            'label',
            { class: 'team-select' },
            t('Team '),
            (() => {
              const select = h(
                'select',
                { onchange: (e: Event) => conn.send({ t: 'setTeam', team: Number((e.target as HTMLSelectElement).value) }) },
                ...TEAM_NAMES.slice(1).map((name, i) => h('option', { value: String(i + 1) }, name)),
              );
              select.value = String(seat.team);
              return select;
            })(),
          )
        : '',
      h(
        'div',
        { class: 'row' },
        h('button', { class: seat.ready ? 'primary active' : 'primary', onclick: () => conn.send({ t: 'setReady', ready: !seat.ready }) }, seat.ready ? t('Doch nicht bereit') : t('Bereit')),
        h('button', { onclick: () => conn.send({ t: 'leaveSeat' }) }, t('Platz räumen')),
      ),
    );
  }
  $('#error').textContent = state.error;

  const seated = lobby.seats.filter((s) => s !== null);
  // Der Gastgeber muss nicht eigens „Bereit“ drücken: Starten heißt bereit.
  const waiting = seated.filter((s) => !s!.connected || (!s!.ready && s!.playerId !== lobby.hostId));
  const allReady = seated.length >= 2 && waiting.length === 0;
  const startHint = allReady
    ? t('{n} Feldherren sind bereit.', { n: seated.length })
    : seated.length < 2
      ? lobby.allowed.bots
        ? t('Für eine Partie braucht es mindestens zwei Feldherren. Allein spielst du gegen KI-Gegner: „+ KI“ an einem freien Platz.')
        : t('Für eine Partie braucht es mindestens zwei Feldherren. KI-Gegner lassen sich im Admin-Panel freischalten.')
      : t('Noch nicht bereit: {names}', { names: waiting.map((s) => s!.name).join(', ') });
  if (lobby.hostId === state.playerId) {
    controls.append(
      h(
        'div',
        { class: 'start' },
        h('button', { class: 'primary', disabled: !allReady, onclick: () => conn.send({ t: 'startGame' }) }, t('Partie starten')),
        h('p', { class: 'hint' }, startHint),
      ),
    );
  } else {
    controls.append(h('p', { class: 'hint' }, t('Der Gastgeber startet die Partie, sobald alle bereit sind.')));
  }

  const isHost = lobby.hostId === state.playerId;
  const current = lobby.maps.find((m) => m.id === lobby.mapId);
  const select = h(
    'select',
    {
      'aria-label': t('Karte wählen'),
      disabled: !isHost,
      title: isHost ? t('Karte wählen') : t('Nur der Gastgeber wählt die Karte'),
      onchange: (e: Event) => conn.send({ t: 'selectMap', mapId: (e.target as HTMLSelectElement).value }),
    },
    ...lobby.maps.map((m) => {
      const opt = h('option', { value: m.id }, t('{name} ({n} Gebiete, bis {max} Spieler)', { name: localName(m), n: m.territoryCount, max: m.maxPlayers }));
      opt.selected = m.id === lobby.mapId;
      return opt;
    }),
  );
  $('#map-select').replaceChildren(select);
  $('#map-title').textContent = current ? t('Karte: {name}', { name: localName(current) }) : t('Karte');
}

/** Feldpost-Overlay: Empfänger aus der laufenden Partie, sonst aus der Lobby. */
function renderChatOverlay(): void {
  if (!chat) chat = new ChatOverlay((text, to) => conn.send({ t: 'chat', text, ...(to ? { to } : {}) }));
  chat.setVisible(!!state.name);
  const players = new Map<string, string>();
  let team = 0;
  if (state.game) {
    for (const p of state.game.players) players.set(p.id, p.name);
    if (state.game.variant?.teams) team = state.game.players.find((p) => p.id === state.playerId)?.team ?? 0;
  } else if (state.lobby) {
    for (const s of state.lobby.seats) if (s) players.set(s.playerId, s.name);
    if (state.lobby.variant.teams) team = state.lobby.seats.find((s) => s?.playerId === state.playerId)?.team ?? 0;
  }
  for (const s of state.lobby?.spectators ?? []) if (s.name) players.set(s.playerId, s.name);
  players.delete(state.playerId);
  chat.update({ playerId: state.playerId, players: [...players].map(([id, name]) => ({ id, name })), team }, state.chat, state.chatTotal);
}

function renderVariant(lobby: LobbyState): void {
  const v = lobby.variant;
  const box = $('#variant');
  const describe = () => {
    const parts: string[] = [MODE_NAMES[v.mode] ?? v.mode];
    if (v.mode === 'rounds') parts[0] += t(' ({n} Runden)', { n: v.roundLimit });
    if (v.teams) parts.push(t('in Teams'));
    if (v.fog) parts.push(t('im Nebel des Krieges'));
    return parts.join(', ');
  };
  const explain: Record<VictoryMode, string> = {
    world: t('Sieg, wer alle Gebiete hält.'),
    rounds: t('Nach dem Rundenlimit gewinnt die höchste Punktzahl: ein Punkt je Gebiet, gehaltene Kontinente zählen ihren Bonus doppelt.'),
    mission: t('Jeder bekommt ein geheimes Ziel. Wer es zuerst erfüllt, gewinnt.'),
  };
  const hints = [explain[v.mode]];
  if (v.teams) hints.push(t('Teams gewinnen gemeinsam, greifen sich nicht an und dürfen Armeen ins Teamgebiet verschieben.'));
  if (v.fog) hints.push(t('Nebel des Krieges: Armeen sieht man nur in eigenen und benachbarten Gebieten, Kämpfe sehen alle.'));
  if (lobby.hostId !== state.playerId) {
    box.replaceChildren(h('p', {}, describe()), h('p', { class: 'hint' }, hints.join(' ')));
    return;
  }
  const send = (change: Partial<Variant>) => conn.send({ t: 'setVariant', variant: { ...v, ...change } });
  const mode = h(
    'select',
    { 'aria-label': t('Siegbedingung'), onchange: (e: Event) => send({ mode: (e.target as HTMLSelectElement).value as VictoryMode, ...((e.target as HTMLSelectElement).value === 'mission' ? { teams: false } : {}) }) },
    h('option', { value: 'world' }, MODE_NAMES.world),
    lobby.allowed.rounds ? h('option', { value: 'rounds' }, MODE_NAMES.rounds) : null,
    lobby.allowed.mission ? h('option', { value: 'mission' }, MODE_NAMES.mission) : null,
  );
  mode.value = v.mode;
  const rounds = h('input', {
    type: 'number',
    min: String(lobby.allowed.roundMin ?? 3),
    max: String(lobby.allowed.roundMax ?? 50),
    value: String(v.roundLimit),
    'aria-label': t('Rundenlimit'),
    class: 'round-limit',
    onchange: (e: Event) => send({ roundLimit: Number((e.target as HTMLInputElement).value) }),
  });
  const teams = h('input', { type: 'checkbox', disabled: v.mode === 'mission', onchange: (e: Event) => send({ teams: (e.target as HTMLInputElement).checked }) });
  teams.checked = v.teams;
  const fog = h('input', { type: 'checkbox', onchange: (e: Event) => send({ fog: (e.target as HTMLInputElement).checked }) });
  fog.checked = !!v.fog;
  box.replaceChildren(
    h('div', { class: 'variant-row' }, mode, v.mode === 'rounds' ? h('label', {}, rounds, t(' Runden')) : null),
    lobby.allowed.teams ? h('label', { class: 'variant-row', title: v.mode === 'mission' ? t('Missionen gibt es nur ohne Teams') : '' }, teams, t(' In Teams spielen')) : '',
    lobby.allowed.fog || v.fog ? h('label', { class: 'variant-row' }, fog, t(' Nebel des Krieges')) : '',
    h('p', { class: 'hint' }, hints.join(' ')),
  );
}

async function renderMap(lobby: LobbyState): Promise<void> {
  if (!lobby.mapId || lobby.mapId === state.shownMapId) return;
  state.shownMapId = lobby.mapId;
  try {
    await loadMapInto($('#map'), lobby.mapId);
  } catch (err) {
    state.shownMapId = '';
    $('#map').replaceChildren(h('p', { class: 'error' }, (err as Error).message));
  }
}

$('#status').after(settingsButton(), infoButton());
installGlobalKeys();
const footerLink = document.querySelector('.footer a');
if (footerLink) footerLink.textContent = t('Admin-Panel');

if (sessionId && isBeamer) {
  document.body.classList.add('beamer');
  document.body.append(beamerCorner([settingsButton()]), beamerStart(() => undefined));
  render();
  conn.connect();
} else if (sessionId) {
  render();
  conn.connect();
} else {
  $('#status').hidden = true;
  void startHome($('#app'));
}
