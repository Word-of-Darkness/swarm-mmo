// The keyboard cursor on the galaxy map: what each key does. The canvas passes in what it
// knows (the loaded bodies, how to open a menu or the send dial) as `MapCursorDeps`, so the
// whole key map runs in a unit test against a hand-made layout.
import type { TFunc } from "./i18n";
import type { Fmt } from "./i18n/format";
import type { Politeness } from "./announcer";
import {
  ARROW_COMPASS,
  compassWord,
  cycleOwn,
  describeBody,
  describeRadar,
  describeStep,
  describeWhereabouts,
  nearestBody,
  radar,
  sameBody,
  stepCursor,
  whereabouts,
  bearing,
  type ArrowDir,
  type BodyRef,
  type GalaxyDisk,
  type MapBody,
  type Relation,
} from "./mapCursor";

/** A hostile swarm on its way to one of your bodies. */
export interface IncomingSwarm {
  sourceX: number;
  sourceY: number;
  targetX: number;
  targetY: number;
  probes: number;
  arrivalMs: number;
}

export interface MapCursorDeps {
  t: TFunc;
  fmt: Fmt;
  now: number;
  announce: (text: string, politeness?: Politeness) => void;
  /** Every body currently loaded, with its state brought up to now. */
  bodies: readonly MapBody[];
  galaxies: readonly GalaxyDisk[];
  incoming: readonly IncomingSwarm[];
  /** Middle of the view, in grid cells. */
  viewCenter: { x: number; y: number };
  /** Centre the camera on a grid position, keeping the zoom. */
  centerOn: (x: number, y: number) => void;
  /** Move the camera about one screen towards a direction, so the next area loads. */
  panToward: (dir: ArrowDir) => void;
  /** Centre on your empire, as the locate button does. */
  goHome: () => void;
  /** Open the ring a tap on one of your own bodies opens. False if it did not open. */
  openRing: (b: MapBody) => boolean;
  /** Open the send dial from `source` at `target`, or false when that pairing cannot send. */
  openSend: (source: BodyRef, target: MapBody) => boolean;
  /** Send the live selection at `target`, as a tap does. False when there is none to send. */
  sendSelectionAt: (target: MapBody) => boolean;
  openOwnerCard: (ownerHex: string) => void;
  /** Toggle a body in the selection. The selection size after, or null for a kind that
   *  cannot be selected. */
  toggleSelected: (b: MapBody) => number | null;
  /** Travel time from the marked source to a target, when it can send there. */
  quote: (source: BodyRef, target: MapBody) => { travelMs: number; outOfRange: boolean } | null;
}

export interface CursorState {
  cursor: BodyRef | null;
  /** The body a send starts from: the keyboard's start of a drag. */
  mark: BodyRef | null;
  /** Who held the cursor's body when it was last read, so a capture under it is said. */
  cursorRelation?: Relation;
}

export const EMPTY_CURSOR: CursorState = { cursor: null, mark: null };

export interface KeyInput {
  key: string;
  shiftKey: boolean;
}

const ARROWS: Record<string, ArrowDir> = {
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
};

/** Only planets and suns launch, so only they can be where a send starts. */
function canSendFrom(b: MapBody): boolean {
  return b.relation === "self" && (b.kind === "planet" || b.kind === "sun");
}

function find(bodies: readonly MapBody[], ref: BodyRef | null): MapBody | null {
  if (!ref) return null;
  return bodies.find((b) => sameBody(b, ref)) ?? null;
}

/** Read a body, adding the travel time from the marked source when there is one. */
function withQuote(deps: MapCursorDeps, state: CursorState, text: string, b: MapBody): string {
  if (!state.mark || sameBody(state.mark, b)) return text;
  const q = deps.quote(state.mark, b);
  if (!q) return `${text}. ${deps.t("cursor.cannotSend")}`;
  if (q.outOfRange) return `${text}. ${deps.t("cursor.outOfRange")}`;
  return `${text}. ${deps.t("cursor.sendTime", Math.round(q.travelMs / 1000))}`;
}

/** Put the cursor on a body: move the camera there and read it. */
function landOn(deps: MapCursorDeps, state: CursorState, b: MapBody, text: string): CursorState {
  deps.centerOn(b.x, b.y);
  deps.announce(withQuote(deps, state, text, b));
  return { ...state, cursor: { kind: b.kind, id: b.id }, cursorRelation: b.relation };
}

/**
 * The cursor as the map gains focus: wherever it was, if that body is still loaded, else
 * the body nearest the middle of the view.
 */
export function enterMap(state: CursorState, deps: MapCursorDeps): CursorState {
  const b = find(deps.bodies, state.cursor) ?? nearestBody(deps.viewCenter, deps.bodies);
  const intro = deps.t("cursor.on");
  if (!b) {
    deps.announce(`${intro} ${deps.t("cursor.empty")}`);
    return { ...state, cursor: null };
  }
  return landOn(deps, state, b, `${intro} ${describeBody(deps.t, deps.fmt, b)}`);
}

/**
 * Handle one key press while the map has focus. Returns whether the key was the cursor's
 * (the caller then stops it reaching the panning and drag-modifier handling) and the new
 * state.
 */
export function handleMapCursorKey(
  e: KeyInput,
  state: CursorState,
  deps: MapCursorDeps,
): { handled: boolean; state: CursorState } {
  const { t, fmt, bodies } = deps;
  const here = find(bodies, state.cursor);
  const origin = here ?? deps.viewCenter;

  const dir = ARROWS[e.key];
  if (dir) {
    const accept = e.shiftKey && here ? (b: MapBody) => b.relation === here.relation : undefined;
    const next = stepCursor(here ?? origin, dir, bodies, accept);
    if (!next) {
      deps.announce(t("cursor.nothing", compassWord(t, ARROW_COMPASS[dir])));
      deps.panToward(dir);
      return { handled: true, state };
    }
    return { handled: true, state: landOn(deps, state, next, describeStep(t, fmt, origin, next)) };
  }

  switch (e.key) {
    case "PageDown":
    case "PageUp": {
      const next = cycleOwn(state.cursor, bodies, e.key === "PageDown" ? 1 : -1);
      if (!next) {
        deps.announce(t("cursor.noOwn"));
        return { handled: true, state };
      }
      return { handled: true, state: landOn(deps, state, next, describeStep(t, fmt, origin, next)) };
    }
    case "Home": {
      deps.goHome();
      const own = bodies.filter((b) => b.relation === "self");
      const strongest = own.reduce<MapBody | null>((best, b) => (!best || b.probes > best.probes ? b : best), null);
      if (!strongest) {
        deps.announce(t("cursor.noOwn"));
        return { handled: true, state };
      }
      return { handled: true, state: landOn(deps, state, strongest, describeStep(t, fmt, origin, strongest)) };
    }
    case "r":
    case "R":
      deps.announce(describeRadar(t, radar({ ...origin, ...state.cursor }, bodies)));
      return { handled: true, state };
    case "l":
    case "L": {
      const parts = [describeWhereabouts(t, whereabouts(origin, deps.galaxies))];
      const home = nearestBody(origin, bodies, (b) => b.relation === "self" && !sameBody(b, state.cursor));
      if (home) {
        const dx = home.x - origin.x;
        const dy = home.y - origin.y;
        parts.push(t("cursor.nearestOwn", Math.round(Math.hypot(dx, dy)), compassWord(t, bearing(dx, dy))));
      }
      if (here) parts.push(describeBody(t, fmt, here));
      deps.announce(parts.join(". "));
      return { handled: true, state };
    }
    case "i":
    case "I": {
      const at = here && here.relation === "self"
        ? deps.incoming.filter((s) => s.targetX === here.x && s.targetY === here.y)
        : [];
      const list = (at.length > 0 ? at : deps.incoming).slice().sort((a, b) => a.arrivalMs - b.arrivalMs);
      if (list.length === 0) {
        deps.announce(t("cursor.incomingNone"));
        return { handled: true, state };
      }
      const lines = list.slice(0, 5).map((s) => {
        const dx = s.sourceX - s.targetX;
        const dy = s.sourceY - s.targetY;
        const target = bodies.find((b) => b.x === s.targetX && b.y === s.targetY && b.relation === "self");
        return t(
          "cursor.incomingOne",
          s.probes,
          compassWord(t, bearing(dx, dy)),
          Math.max(0, Math.round((s.arrivalMs - deps.now) / 1000)),
          target ? describeBody(t, fmt, target) : "",
        );
      });
      deps.announce([t("cursor.incoming", list.length), ...lines].join(". "), "assertive");
      return { handled: true, state };
    }
    case "s":
    case "S": {
      if (!here) return { handled: true, state };
      if (sameBody(state.mark, here)) {
        deps.announce(t("cursor.unmarked"));
        return { handled: true, state: { ...state, mark: null } };
      }
      if (!canSendFrom(here)) {
        deps.announce(t("cursor.cannotMark"));
        return { handled: true, state };
      }
      deps.announce(t("cursor.marked", describeBody(t, fmt, here)));
      return { handled: true, state: { ...state, mark: { kind: here.kind, id: here.id } } };
    }
    case " ": {
      if (!here) return { handled: true, state };
      const size = deps.toggleSelected(here);
      if (size === null) deps.announce(t("cursor.cannotSelect"));
      else deps.announce(t("cursor.selection", size));
      return { handled: true, state };
    }
    case "Enter": {
      if (!here) return { handled: true, state };
      if (state.mark && !sameBody(state.mark, here)) {
        if (!deps.openSend(state.mark, here)) deps.announce(t("cursor.cannotSend"));
        return { handled: true, state };
      }
      if (here.relation !== "self" && deps.sendSelectionAt(here)) return { handled: true, state };
      if (here.relation === "self") {
        if (!deps.openRing(here)) deps.announce(t("cursor.noMenu"));
        return { handled: true, state };
      }
      if (here.ownerHex) deps.openOwnerCard(here.ownerHex);
      else deps.announce(describeBody(t, fmt, here));
      return { handled: true, state };
    }
    case "Escape":
      // The mark is the one layer the canvas's own Escape does not know about. Anything
      // else (an open menu, the selection) falls through to it.
      if (state.mark) {
        deps.announce(t("cursor.unmarked"));
        return { handled: true, state: { ...state, mark: null } };
      }
      return { handled: false, state };
    default:
      return { handled: false, state };
  }
}

/**
 * What to say when the bodies under the cursor or the mark have changed since the last
 * look: a marked source that is no longer yours, or the body under the cursor changing
 * hands. A cursor body that is merely not loaded (the camera was panned away by hand) is
 * kept, silently: it is read again once it streams back in.
 */
export function reconcileCursor(
  state: CursorState,
  bodies: readonly MapBody[],
  t: TFunc,
  fmt: Fmt,
): { state: CursorState; notice: string | null } {
  let next = state;
  const notices: string[] = [];
  if (state.mark) {
    const m = find(bodies, state.mark);
    if (m && !canSendFrom(m)) {
      next = { ...next, mark: null };
      notices.push(t("cursor.markLost"));
    }
  }
  const c = find(bodies, state.cursor);
  if (c && state.cursorRelation && c.relation !== state.cursorRelation) {
    notices.push(t("cursor.changedHands", describeBody(t, fmt, c)));
  }
  if (c && c.relation !== state.cursorRelation) next = { ...next, cursorRelation: c.relation };
  return { state: next, notice: notices.length > 0 ? notices.join(" ") : null };
}
