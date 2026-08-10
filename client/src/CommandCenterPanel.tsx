import { useEffect, useMemo, useState, type RefObject } from "react";
import { Crosshair, Plus, X } from "lucide-react";
import { DbConnection } from "./generated";
import SidePanel from "./SidePanel";
import ConfirmDialog from "./ConfirmDialog";
import { useDbChange } from "./useDbChange";
import { setCommandCenterSubscription } from "./db";
import { CYAN, PINK, TEXT_COLOR, COMMAND_CENTER_COST_CREDITS, COMMAND_CENTER_PERIOD_DAYS, FEATURE_COMMAND_CENTER } from "./constants";
import {
  PanelBox,
  SectionLabel,
  panelButtonStyle,
  panelInputStyle,
  panelTabStyle,
  TEXT_FAINT,
  TEXT_GHOST,
  TEXT_DIM,
  TONE_WARN,
} from "./PanelUI";
import type { GameCanvasHandle } from "./GameCanvas";
import { collectBodies } from "./commandCenterFacts";
import { findPlayerByHex, findPlayerPrivateByHex, isMeteorite, nearestGalaxyId } from "./dbHelpers";
import { hexOf } from "./identityHex";
import {
  SUBJECTS,
  actionsFor,
  emptyQuery,
  encode,
  factNeeds,
  actionLabelKey,
  actionOperandKey,
  actionUnitKey,
  commandProblemText,
  filterLabel,
  filterOperandKey,
  filterUnitKey,
  filtersFor,
  getAction,
  getFilter,
  PREVIEW_SCAN_LIMIT,
  retargetQuery,
  subjectLabelKey,
  tally as runTally,
  validate,
  type CommandProblem,
  type Query,
  type Subject,
} from "./commandCenter";
import { hasKey, useT } from "./i18n";
import type { Key } from "./i18n";

const MAX_RESULT_ROWS = 100;
// How often the panel re-reads the wall clock: often enough that probe counts and
// "days left" stay honest, rarely enough to be free.
const CLOCK_INTERVAL_MS = 30_000;
// Settle time before a `serverPreview` action asks the server to count. Long enough
// that dragging the percentage input is one call rather than one per keystroke.
const PREVIEW_DEBOUNCE_MS = 300;

/**
 * Per `FilterDef.fromMap` kind: how many leading operands the map fills, what the
 * "take it from the view" button says, and how the filled values read back.
 */
const FROM_MAP = {
  point: { fills: 2, viewLabelKey: "cc.viewCentre", readoutKey: "cc.readout.point" },
  galaxy: { fills: 1, viewLabelKey: "cc.galaxyInView", readoutKey: "cc.readout.galaxy" },
} as const;

/** The counts the footer shows, from either the local evaluator or the server. */
interface PreviewCounts {
  matched: number;
  changed: number;
  skipped: number;
  /** Server-only: the walk hit its scan limit, so these are a lower bound. */
  truncated?: boolean;
}

interface PendingApply {
  detail: string;
  run: () => void;
}

export default function CommandCenterPanel({
  conn,
  myIdentity,
  open,
  onClose,
  canvasRef,
}: {
  conn: DbConnection;
  myIdentity: string;
  open: boolean;
  onClose: () => void;
  canvasRef: RefObject<GameCanvasHandle | null>;
}) {
  const version = useDbChange([
    conn.db.planet,
    conn.db.sun,
    conn.db.black_hole,
    conn.db.swarm,
    conn.db.sun_swarm,
    conn.db.upgrade_automation,
    conn.db.attack_automation,
    conn.db.sun_attack_automation,
    conn.db.feature_subscription,
    conn.db.player,
    conn.db.player_private,
  ]);

  const [query, setQuery] = useState<Query>(() => emptyQuery("planet"));
  const [addingFilter, setAddingFilter] = useState(false);
  const [pending, setPending] = useState<PendingApply | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // The panel keeps its own clock. Two things need one and neither can read it
  // during render: probe counts are extrapolated from the last materialized tick,
  // and a lapsed subscription writes nothing to the database, so no table change
  // would ever re-render the panel to re-lock it.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!open) return;
    const t = setInterval(() => setNow(Date.now()), CLOCK_INTERVAL_MS);
    return () => clearInterval(t);
  }, [open]);

  const player = findPlayerByHex(conn, myIdentity);
  const priv = findPlayerPrivateByHex(conn, myIdentity);
  let subscription;
  for (const s of conn.db.feature_subscription.iter()) {
    if (hexOf(s.playerId) === myIdentity && s.featureId === FEATURE_COMMAND_CENTER) { subscription = s; break; }
  }

  const verified = player?.verified ?? false;
  const credits = Number(priv?.credits ?? 0n);
  const expiresAtMs = subscription ? Number(subscription.expiresAt.toMillis()) : 0;
  const msLeft = Math.max(0, expiresAtMs - now);
  const active = verified && msLeft > 0;
  const daysLeft = msLeft > 0 ? Math.max(1, Math.round(msLeft / 86_400_000)) : 0;

  // Hold the owner-scoped subscription only while the panel is open and usable.
  const needsAllSuns = query.subject === "blackhole";
  useEffect(() => {
    setCommandCenterSubscription(open && active, needsAllSuns);
    return () => setCommandCenterSubscription(false);
  }, [open, active, needsAllSuns]);

  const needs = useMemo(() => factNeeds(query), [query]);
  // The galaxy the map-picked target sits in, so each body can price the border toll
  // against its own. Mirrors `PickedTarget.galaxy_id` server-side; null when the action
  // needs no picked target, or the target has since vanished.
  const pickedGalaxyId = useMemo(() => {
    void version;
    if (query.targetId === 0n) return null;
    const body = query.targetIsSun
      ? conn.db.sun.sun_id.find(query.targetId)
      : conn.db.planet.planetId.find(query.targetId);
    return body?.galaxyId ?? null;
  }, [conn, query.targetId, query.targetIsSun, version]);
  const bodies = useMemo(() => {
    // The SpacetimeDB cache is mutated in place, so no other dependency here would
    // ever tell the memo that the rows moved. `version` is what does: useDbChange
    // bumps it whenever a watched table changes.
    void version;
    return open && active
      ? collectBodies(conn, myIdentity, query, needs, now, pickedGalaxyId)
      : [];
  }, [conn, myIdentity, query, needs, open, active, now, version, pickedGalaxyId]);

  // A meteorite expires within the hour, so `set_attack_automation` refuses it and a
  // relay pointed at one would walk the empire and change nothing. Caught here so the
  // panel says why instead of reporting a batch that quietly did nothing. Sending
  // probes at a meteorite is still allowed, so only the relay action is checked.
  const meteoriteTarget =
    query.action === "relay_picked_target" &&
    !query.targetIsSun &&
    query.targetId !== 0n &&
    isMeteorite(conn, query.targetId)
      ? ({ key: "cc.error.meteoriteTarget", args: [] } as CommandProblem)
      : null;
  const error = validate(query) ?? meteoriteTarget;
  const { tally: localTally, matches } = useMemo(
    () => (error ? { tally: { matched: 0, changed: 0, skipped: 0 }, matches: [] } : runTally(query, bodies)),
    [query, bodies, error]
  );

  const t = useT();
  /** The subject as a countable noun, so "1 planet" and "2 planets" both read right. */
  const subjectNoun = (count: number) =>
    (t as (key: Key, n: number) => string)(`noun.${query.subject}` as Key, count);
  const action = getAction(query.action);

  // ── Server-counted preview ──
  //
  // The local evaluator cannot judge an action that resolves an unclaimed target:
  // the client only subscribes to its own bodies. For those, ask the server what it
  // would do. The local tally stays on screen until the answer lands, and takes over
  // again if the call fails, so the panel is never blank.
  // Also asked when the local estimate would leave nothing to do. This side's floors are
  // priced from a subscription-limited view: a planet beside an ALLIED sun the client has
  // not subscribed to reads as not-near, so its Conversion discount is missed and its
  // floor comes out too high. Without this the panel would dead-button Apply on a batch
  // the server would happily run. Asking in exactly that case makes any client/server
  // floor disagreement cost a round trip rather than the whole command.
  const localTallyIsEmpty = localTally.matched > 0 && localTally.changed === 0;
  const wantsServerCount = !error && ((action?.serverPreview ?? false) || localTallyIsEmpty);
  // The answer is stored with the query it answers rather than being cleared when the
  // query changes, so a stale result is ignored by comparison instead of by a
  // setState during render.
  const queryKey = useMemo(
    () => JSON.stringify(query, (_k, v) => (typeof v === "bigint" ? v.toString() : v)),
    [query]
  );
  const [preview, setPreview] = useState<{ key: string; counts: PreviewCounts | null } | null>(null);

  useEffect(() => {
    if (!open || !active || !wantsServerCount) return;
    let live = true;
    const timer = setTimeout(() => {
      conn.procedures
        .previewCommand({ req: encode(query) })
        .then((p) => {
          if (!live) return;
          setPreview({
            key: queryKey,
            counts: {
              matched: p.matched,
              changed: p.changed,
              skipped: p.skipped,
              truncated: p.truncated,
            },
          });
        })
        .catch(() => {
          // A null count falls back to the local estimate rather than blocking Apply
          // on a transport failure. The server re-checks everything on Apply anyway.
          if (live) setPreview({ key: queryKey, counts: null });
        });
    }, PREVIEW_DEBOUNCE_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [conn, query, queryKey, open, active, wantsServerCount]);

  const answered = preview?.key === queryKey ? preview : null;
  const serverTally = answered?.counts ?? null;
  // Still waiting, whether in the debounce or in flight.
  const counting = wantsServerCount && answered === null;

  // What the footer reads and what Apply is gated on: one value, so the button can
  // never disagree with the number next to it.
  const tally = serverTally ?? localTally;
  const availableFilters = filtersFor(query.subject).filter(
    (f) => !query.filters.some((a) => a.id === f.id)
  );

  function setSubject(subject: Subject) {
    setQuery((q) => retargetQuery(q, subject));
    setNotice(null);
  }

  /**
   * The leading operands of a `fromMap` filter, read off the map. A point takes the
   * position; a galaxy takes the selected body's own galaxy, or the one nearest the
   * middle of the view when there is no selection to ask.
   *
   * Null when the selection was asked for and the map does not hold exactly one body,
   * which is the only failure a player can walk into.
   */
  function mapValues(kind: "point" | "galaxy", from: "selection" | "view"): number[] | null {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const picked = from === "selection" ? canvas.getPickedBody() : null;
    if (from === "selection" && !picked) return null;
    const at = picked ?? canvas.getViewCenter();
    if (kind === "point") return [at.x, at.y];
    if (picked) {
      const body = picked.isSun
        ? conn.db.sun.sun_id.find(picked.id)
        : conn.db.planet.planetId.find(picked.id);
      return body ? [Number(body.galaxyId)] : null;
    }
    const galaxyId = nearestGalaxyId(conn, at.x, at.y);
    return galaxyId === null ? null : [Number(galaxyId)];
  }

  function addFilter(id: string) {
    const def = getFilter(id);
    if (!def) return;
    const values = def.operands.map((o) => o.default);
    if (def.fromMap) {
      // Land on somewhere the player is actually looking. The bare defaults are (0, 0)
      // and galaxy 0: the middle of the first galaxy ever created, and an id no galaxy
      // has. A freshly added filter would otherwise match nothing at all.
      const leading = mapValues(def.fromMap, "selection") ?? mapValues(def.fromMap, "view");
      leading?.forEach((v, i) => (values[i] = v));
    }
    setQuery((q) => ({ ...q, filters: [...q.filters, { id, values }] }));
    setAddingFilter(false);
  }

  function placeFilter(id: string, kind: "point" | "galaxy", from: "selection" | "view") {
    const leading = mapValues(kind, from);
    if (!leading) {
      setNotice(t("cc.pickOneBody"));
      return;
    }
    setNotice(null);
    setQuery((q) => ({
      ...q,
      filters: q.filters.map((f) =>
        f.id === id
          ? { ...f, values: f.values.map((v, i) => (i < leading.length ? leading[i] : v)) }
          : f
      ),
    }));
  }

  function removeFilter(id: string) {
    setQuery((q) => ({
      ...q,
      // Dropping a filter that others depend on takes them with it, rather than
      // leaving the query in a state the panel would then refuse to run.
      filters: q.filters.filter((f) => f.id !== id && getFilter(f.id)?.requires !== id),
    }));
  }

  function setFilterValue(id: string, index: number, value: number) {
    setQuery((q) => ({
      ...q,
      filters: q.filters.map((f) =>
        f.id === id ? { ...f, values: f.values.map((v, i) => (i === index ? value : v)) } : f
      ),
    }));
  }

  function pickTargetFromMap() {
    const picked = canvasRef.current?.getPickedBody();
    if (!picked) {
      setNotice(t("cc.pickOneBody"));
      return;
    }
    setNotice(null);
    setQuery((q) => ({ ...q, targetId: picked.id, targetIsSun: picked.isSun }));
  }

  function selectMatchesOnMap() {
    if (query.subject === "blackhole") {
      // Black holes are not part of the map's selection model; focus the first
      // match instead, which is the useful thing to do with one.
      const first = matches[0];
      if (first) canvasRef.current?.focusPlanet(first.x, first.y);
      return;
    }
    canvasRef.current?.selectBodies(query.subject, matches.map((m) => m.id));
    setNotice(t("cc.selectedOnMap", String(matches.length), subjectNoun(matches.length)));
  }

  function apply() {
    if (error || tally.changed === 0) return;
    if (action?.clientOnly) {
      selectMatchesOnMap();
      return;
    }
    const run = () => {
      conn.reducers.runCommand({ req: encode(query) });
      setNotice(
        t(
          "cc.running",
          action ? t(actionLabelKey(action.id) as Key) : "",
          String(tally.changed),
          subjectNoun(tally.changed),
        ),
      );
    };
    if (action?.confirm) {
      setPending({
        detail: t(
          "cc.confirmDetail",
          t(actionLabelKey(action.id) as Key),
          String(tally.changed),
          String(tally.matched),
          subjectNoun(tally.matched),
        ),
        run,
      });
      return;
    }
    run();
  }

  // While the server is still counting, its answer is what decides, so Apply waits
  // for it rather than acting on a number about to be replaced.
  const applyEnabled = !error && tally.changed > 0 && !counting;

  return (
    <SidePanel title={t("skins.commandCenter")} open={open} onClose={onClose}>
      {!active && (
        <PanelBox style={{ color: TEXT_COLOR, fontSize: "0.75rem", lineHeight: 1.5 }}>
          {!verified ? (
            <>{t("cc.verifyToRent")}</>
          ) : (
            <>
              The Command Center selects planets, suns and black holes by condition and
              applies one action to all of them. {COMMAND_CENTER_COST_CREDITS} credits for{" "}
              {COMMAND_CENTER_PERIOD_DAYS} days. Automation you set up with it keeps
              running after the subscription ends.
              <div style={{ marginTop: 10 }}>
                <button
                  style={panelButtonStyle({
                    enabled: credits >= COMMAND_CENTER_COST_CREDITS,
                    filled: true,
                  })}
                  disabled={credits < COMMAND_CENTER_COST_CREDITS}
                  onClick={() =>
                    setPending({
                      detail: `${COMMAND_CENTER_COST_CREDITS} credits for ${COMMAND_CENTER_PERIOD_DAYS} days of Command Center access.`,
                      run: () => conn.reducers.buyCommandCenter({}),
                    })
                  }
                >
                  Rent for {COMMAND_CENTER_COST_CREDITS} credits
                </button>
                {credits < COMMAND_CENTER_COST_CREDITS && (
                  <div style={{ color: TEXT_FAINT, fontSize: "0.7rem", marginTop: 6 }}>
                    You have {credits} credits. Buy more under Skins.
                  </div>
                )}
              </div>
            </>
          )}
        </PanelBox>
      )}

      {active && (
        <>
          <div style={{ color: TEXT_FAINT, fontSize: "0.7rem" }}>
            {daysLeft} {daysLeft === 1 ? "day" : "days"} left
            <button
              style={{
                ...panelButtonStyle({
                  enabled: credits >= COMMAND_CENTER_COST_CREDITS,
                  tone: "neutral",
                  size: "sm",
                }),
                marginLeft: 8,
              }}
              disabled={credits < COMMAND_CENTER_COST_CREDITS}
              onClick={() =>
                setPending({
                  detail: `${COMMAND_CENTER_COST_CREDITS} credits adds ${COMMAND_CENTER_PERIOD_DAYS} days to the ${daysLeft} you have left.`,
                  run: () => conn.reducers.buyCommandCenter({}),
                })
              }
            >
              Renew
            </button>
          </div>

          {/* ── SELECT ── */}
          <PanelBox>
            <SectionLabel>{t("cc.selectOnMap")}</SectionLabel>
            <div style={{ display: "flex", gap: 6 }}>
              {SUBJECTS.map((s) => (
                <button
                  key={s.id}
                  style={panelTabStyle(query.subject === s.id)}
                  onClick={() => setSubject(s.id)}
                >
                  {t(subjectLabelKey(s.id) as Key)}
                </button>
              ))}
            </div>
          </PanelBox>

          {/* ── FILTER ── */}
          <PanelBox>
            <SectionLabel>{t("cc.section.filter")}</SectionLabel>
            {query.filters.length === 0 && (
              <div style={{ color: TEXT_GHOST, fontSize: "0.72rem", marginBottom: 6 }}>
                {t("cc.noFilters", subjectNoun(2))}
              </div>
            )}
            {query.filters.map((f) => {
              const def = getFilter(f.id)!;
              const removeButton = (
                <button
                  aria-label={t("cc.removeFilter", filterLabel(def, query.subject, t))}
                  onClick={() => removeFilter(f.id)}
                  style={{ background: "none", border: "none", color: TEXT_FAINT, cursor: "pointer", padding: 2 }}
                >
                  <X size={13} />
                </button>
              );

              // A `fromMap` filter's leading operands come off the map, so they show as a
              // readout and two buttons instead of number inputs. Nothing in the game
              // shows a player a grid coordinate or a galaxy id to type.
              if (def.fromMap) {
                const kind = def.fromMap;
                const meta = FROM_MAP[kind];
                return (
                  <div key={f.id} style={{ marginBottom: 8 }}>
                    <div style={{ alignItems: "center", display: "flex", gap: 6 }}>
                      <span style={{ color: TEXT_COLOR, flex: 1, fontSize: "0.72rem" }}>
                        {filterLabel(def, query.subject, t)}
                      </span>
                      {removeButton}
                    </div>
                    <div style={{ display: "flex", gap: 6, marginTop: 4 }}>
                      <button
                        style={{
                          ...panelButtonStyle({ tone: "neutral" }),
                          alignItems: "center",
                          display: "flex",
                          gap: 4,
                        }}
                        onClick={() => placeFilter(f.id, kind, "selection")}
                      >
                        <Crosshair size={12} /> Map selection
                      </button>
                      <button
                        style={panelButtonStyle({ tone: "neutral" })}
                        onClick={() => placeFilter(f.id, kind, "view")}
                      >
                        {t(meta.viewLabelKey)}
                      </button>
                    </div>
                    <div style={{ color: CYAN, fontSize: "0.7rem", marginTop: 4 }}>
                      {(t as (k: Key, ...a: string[]) => string)(
                        meta.readoutKey,
                        ...f.values.map(String),
                      )}
                    </div>
                    {def.operands.map((spec, i) =>
                      i < meta.fills ? null : (
                        <div
                          key={i}
                          style={{ alignItems: "center", display: "flex", gap: 6, marginTop: 4 }}
                        >
                          <span style={{ color: TEXT_DIM, flex: 1, fontSize: "0.72rem" }}>
                            {t(filterOperandKey(f.id, i) as Key)}
                          </span>
                          <input
                            type="number"
                            aria-label={`${f.id} ${t(filterOperandKey(f.id, i) as Key)}`}
                            min={spec.min}
                            max={spec.max}
                            value={f.values[i]}
                            onChange={(e) => setFilterValue(f.id, i, Number(e.target.value))}
                            style={{ ...panelInputStyle, width: 74 }}
                          />
                          {hasKey(filterUnitKey(f.id, i)) && (
                            <span style={{ color: TEXT_FAINT, fontSize: "0.72rem" }}>
                              {t(filterUnitKey(f.id, i) as Key)}
                            </span>
                          )}
                        </div>
                      )
                    )}
                  </div>
                );
              }

              return (
                <div
                  key={f.id}
                  style={{ alignItems: "center", display: "flex", gap: 6, marginBottom: 6 }}
                >
                  <span style={{ color: TEXT_COLOR, flex: 1, fontSize: "0.72rem" }}>
                    {filterLabel(def, query.subject, t)}
                  </span>
                  {def.operands.map((spec, i) => (
                    <input
                      key={i}
                      type="number"
                      aria-label={`${f.id} ${t(filterOperandKey(f.id, i) as Key)}`}
                      min={spec.min}
                      max={spec.max}
                      value={f.values[i]}
                      onChange={(e) => setFilterValue(f.id, i, Number(e.target.value))}
                      style={{ ...panelInputStyle, width: 74 }}
                    />
                  ))}
                  {removeButton}
                </div>
              );
            })}

            {addingFilter ? (
              <select
                autoFocus
                aria-label={t("cc.chooseFilter")}
                defaultValue=""
                onChange={(e) => addFilter(e.target.value)}
                onBlur={() => setAddingFilter(false)}
                style={panelInputStyle}
              >
                <option value="" disabled>
                  Choose a filter…
                </option>
                {availableFilters.map((f) => (
                  <option key={f.id} value={f.id}>
                    {filterLabel(f, query.subject, t)}
                  </option>
                ))}
              </select>
            ) : (
              <button
                style={{
                  ...panelButtonStyle({ enabled: availableFilters.length > 0, tone: "neutral" }),
                  alignItems: "center",
                  display: "flex",
                  gap: 4,
                }}
                disabled={availableFilters.length === 0}
                onClick={() => setAddingFilter(true)}
              >
                <Plus size={12} /> Add filter
              </button>
            )}
          </PanelBox>

          {/* ── ACTION ── */}
          <PanelBox>
            <SectionLabel>{t("cc.section.action")}</SectionLabel>
            <select
              aria-label={t("cc.section.action")}
              value={query.action}
              onChange={(e) => {
                const next = getAction(e.target.value);
                setQuery((q) => ({
                  ...q,
                  action: e.target.value,
                  actionValue: next?.operand?.default ?? 0,
                }));
                setNotice(null);
              }}
              style={panelInputStyle}
            >
              {actionsFor(query.subject).map((a) => (
                <option key={a.id} value={a.id}>
                  {t(actionLabelKey(a.id) as Key)}
                </option>
              ))}
            </select>

            {action?.operand && (
              <div style={{ alignItems: "center", display: "flex", gap: 6, marginTop: 8 }}>
                <span style={{ color: TEXT_DIM, fontSize: "0.72rem", flex: 1 }}>
                  {t(actionOperandKey(action.id) as Key)}
                </span>
                <input
                  type="number"
                  aria-label={t(actionOperandKey(action.id) as Key)}
                  min={action.operand.min}
                  max={action.operand.max}
                  value={query.actionValue}
                  onChange={(e) => setQuery((q) => ({ ...q, actionValue: Number(e.target.value) }))}
                  style={{ ...panelInputStyle, width: 88 }}
                />
                {hasKey(actionUnitKey(action.id)) && (
                  <span style={{ color: TEXT_FAINT, fontSize: "0.72rem" }}>
                    {t(actionUnitKey(action.id) as Key)}</span>
                )}
              </div>
            )}

            {action?.target && (
              <div style={{ alignItems: "center", display: "flex", gap: 6, marginTop: 8 }}>
                <button
                  style={{
                    ...panelButtonStyle({ tone: "neutral" }),
                    alignItems: "center",
                    display: "flex",
                    gap: 4,
                  }}
                  onClick={pickTargetFromMap}
                >
                  <Crosshair size={12} /> Use map selection
                </button>
                <span style={{ color: query.targetId === 0n ? TEXT_FAINT : CYAN, fontSize: "0.7rem" }}>
                  {query.targetId === 0n
                    ? "no target"
                    : `${query.targetIsSun ? "sun" : "planet"} #${query.targetId}`}
                </span>
              </div>
            )}
          </PanelBox>

          {/* ── PREVIEW ── */}
          <PanelBox>
            {error ? (
              <div style={{ color: PINK, fontSize: "0.72rem" }}>
                {commandProblemText(error, t)}
              </div>
            ) : (
              <div style={{ color: TEXT_COLOR, fontSize: "0.75rem" }}>
                <b style={{ color: CYAN }}>{tally.matched}</b> of {bodies.length}{" "}
                {subjectNoun(bodies.length)} matched · <b>{tally.changed}</b> will change
                {tally.skipped > 0 && (
                  <>
                    {" "}
                    ·{" "}
                    <span style={{ color: TONE_WARN }}>
                      {tally.skipped} skipped, payload below the conversion floor
                    </span>
                  </>
                )}
                {counting && (
                  <div style={{ color: TEXT_FAINT, marginTop: 4 }}>{t("cc.checkingWithServer")}</div>
                )}
                {/* Matched minus changed minus skipped has no single explanation: a
                    body already carrying the automation, one aimed at itself and one
                    with no target all land in it. The counts above say how many will
                    change; guessing a reason for the rest is how this line used to
                    claim an empty galaxy for a batch that was simply already applied. */}
                {serverTally?.truncated && (
                  <div style={{ color: TEXT_FAINT, marginTop: 4 }}>
                    Counted the first {PREVIEW_SCAN_LIMIT.toLocaleString()} {subjectNoun(PREVIEW_SCAN_LIMIT)}; the
                    real totals are higher.
                  </div>
                )}
              </div>
            )}

            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 10 }}>
              <button
                style={panelButtonStyle({ enabled: matches.length > 0, tone: "neutral" })}
                disabled={matches.length === 0}
                onClick={selectMatchesOnMap}
              >
                Select on map
              </button>
              <button
                style={panelButtonStyle({ enabled: applyEnabled, filled: true })}
                disabled={!applyEnabled}
                onClick={apply}
              >
                Apply
              </button>
            </div>

            {notice && (
              <div style={{ color: TEXT_FAINT, fontSize: "0.7rem", marginTop: 8 }}>{notice}</div>
            )}
          </PanelBox>

          {/* ── RESULTS ── */}
          {matches.length > 0 && (
            <PanelBox>
              <SectionLabel>
                Matches
                {matches.length > MAX_RESULT_ROWS && ` (showing ${MAX_RESULT_ROWS} of ${matches.length})`}
              </SectionLabel>
              <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                {matches.slice(0, MAX_RESULT_ROWS).map((m) => (
                  <button
                    key={m.id.toString()}
                    onClick={() => canvasRef.current?.focusPlanet(m.x, m.y)}
                    style={{
                      background: "none",
                      border: "none",
                      color: TEXT_COLOR,
                      cursor: "pointer",
                      display: "flex",
                      fontSize: "0.7rem",
                      gap: 8,
                      justifyContent: "space-between",
                      padding: "2px 0",
                      textAlign: "left",
                    }}
                  >
                    <span style={{ color: TEXT_FAINT }}>#{m.id.toString()}</span>
                    {query.subject === "planet" && <span>L{m.level}</span>}
                    <span>{m.probes.toLocaleString()}</span>
                  </button>
                ))}
              </div>
            </PanelBox>
          )}
        </>
      )}

      {pending && (
        <ConfirmDialog
          open
          title={t("skins.commandCenter")}
          detail={pending.detail}
          confirmLabel={t("common.confirm")}
          onConfirm={() => {
            pending.run();
            setPending(null);
          }}
          onCancel={() => setPending(null)}
        />
      )}
    </SidePanel>
  );
}
