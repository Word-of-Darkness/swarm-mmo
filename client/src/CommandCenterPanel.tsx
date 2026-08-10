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
import { findPlayerByHex, findPlayerPrivateByHex, isMeteorite } from "./dbHelpers";
import { hexOf } from "./identityHex";
import {
  SUBJECTS,
  actionsFor,
  emptyQuery,
  encode,
  factNeeds,
  filterLabel,
  filtersFor,
  getAction,
  getFilter,
  PREVIEW_SCAN_LIMIT,
  retargetQuery,
  tally as runTally,
  validate,
  type Query,
  type Subject,
} from "./commandCenter";

const MAX_RESULT_ROWS = 100;
// How often the panel re-reads the wall clock: often enough that probe counts and
// "days left" stay honest, rarely enough to be free.
const CLOCK_INTERVAL_MS = 30_000;
// Settle time before a `serverPreview` action asks the server to count. Long enough
// that dragging the percentage input is one call rather than one per keystroke.
const PREVIEW_DEBOUNCE_MS = 300;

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
      ? "A meteorite cannot be an automation target."
      : null;
  const error = validate(query) ?? meteoriteTarget;
  const { tally: localTally, matches } = useMemo(
    () => (error ? { tally: { matched: 0, changed: 0, skipped: 0 }, matches: [] } : runTally(query, bodies)),
    [query, bodies, error]
  );

  const subjectMeta = SUBJECTS.find((s) => s.id === query.subject)!;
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

  /** Where a `point` filter should sit: the single body selected on the map, or the
   *  middle of the view. Null when the selection was asked for and the map does not
   *  hold exactly one body, which is the only case a player can hit. */
  function mapPoint(from: "selection" | "view"): { x: number; y: number } | null {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    if (from === "view") return canvas.getViewCenter();
    const picked = canvas.getPickedBody();
    return picked ? { x: picked.x, y: picked.y } : null;
  }

  function addFilter(id: string) {
    const def = getFilter(id);
    if (!def) return;
    const values = def.operands.map((o) => o.default);
    if (def.point) {
      // Land on somewhere the player is actually looking. The bare default is (0, 0),
      // which is the middle of the first galaxy ever created and nowhere near most
      // empires, so a freshly added filter would otherwise match nothing.
      const point = mapPoint("selection") ?? mapPoint("view");
      if (point) {
        values[0] = point.x;
        values[1] = point.y;
      }
    }
    setQuery((q) => ({ ...q, filters: [...q.filters, { id, values }] }));
    setAddingFilter(false);
  }

  function centreFilter(id: string, from: "selection" | "view") {
    const point = mapPoint(from);
    if (!point) {
      setNotice("Select exactly one planet or sun on the map first.");
      return;
    }
    setNotice(null);
    setQuery((q) => ({
      ...q,
      filters: q.filters.map((f) =>
        f.id === id
          ? { ...f, values: f.values.map((v, i) => (i === 0 ? point.x : i === 1 ? point.y : v)) }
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
      setNotice("Select exactly one planet or sun on the map first.");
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
    setNotice(`${matches.length} ${subjectMeta.plural} selected on the map.`);
  }

  function apply() {
    if (error || tally.changed === 0) return;
    if (action?.clientOnly) {
      selectMatchesOnMap();
      return;
    }
    const run = () => {
      conn.reducers.runCommand({ req: encode(query) });
      setNotice(`Running "${action?.label}" on ${tally.changed} ${subjectMeta.plural}.`);
    };
    if (action?.confirm) {
      setPending({
        detail: `${action.label} — ${tally.changed} of your ${tally.matched} matched ${subjectMeta.plural} will change.`,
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
    <SidePanel title="Command Center" open={open} onClose={onClose}>
      {!active && (
        <PanelBox style={{ color: TEXT_COLOR, fontSize: "0.75rem", lineHeight: 1.5 }}>
          {!verified ? (
            <>Verify your email to rent the Command Center.</>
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
            <SectionLabel>Select</SectionLabel>
            <div style={{ display: "flex", gap: 6 }}>
              {SUBJECTS.map((s) => (
                <button
                  key={s.id}
                  style={panelTabStyle(query.subject === s.id)}
                  onClick={() => setSubject(s.id)}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </PanelBox>

          {/* ── FILTER ── */}
          <PanelBox>
            <SectionLabel>Filter</SectionLabel>
            {query.filters.length === 0 && (
              <div style={{ color: TEXT_GHOST, fontSize: "0.72rem", marginBottom: 6 }}>
                No filters: every one of your {subjectMeta.plural}.
              </div>
            )}
            {query.filters.map((f) => {
              const def = getFilter(f.id)!;
              const removeButton = (
                <button
                  aria-label={`Remove ${f.id}`}
                  onClick={() => removeFilter(f.id)}
                  style={{ background: "none", border: "none", color: TEXT_FAINT, cursor: "pointer", padding: 2 }}
                >
                  <X size={13} />
                </button>
              );

              // A point filter's centre comes off the map, so its first two operands are
              // a readout and two buttons instead of number inputs. Nothing in the game
              // shows a player a grid coordinate to type.
              if (def.point) {
                return (
                  <div key={f.id} style={{ marginBottom: 8 }}>
                    <div style={{ alignItems: "center", display: "flex", gap: 6 }}>
                      <span style={{ color: TEXT_COLOR, flex: 1, fontSize: "0.72rem" }}>
                        {filterLabel(def, query.subject)}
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
                        onClick={() => centreFilter(f.id, "selection")}
                      >
                        <Crosshair size={12} /> Map selection
                      </button>
                      <button
                        style={panelButtonStyle({ tone: "neutral" })}
                        onClick={() => centreFilter(f.id, "view")}
                      >
                        View centre
                      </button>
                    </div>
                    <div style={{ color: CYAN, fontSize: "0.7rem", marginTop: 4 }}>
                      centred on {f.values[0]}, {f.values[1]}
                    </div>
                    {def.operands.map((spec, i) =>
                      i < 2 ? null : (
                        <div
                          key={i}
                          style={{ alignItems: "center", display: "flex", gap: 6, marginTop: 4 }}
                        >
                          <span style={{ color: TEXT_DIM, flex: 1, fontSize: "0.72rem" }}>
                            {spec.label}
                          </span>
                          <input
                            type="number"
                            aria-label={`${f.id} ${spec.label}`}
                            min={spec.min}
                            max={spec.max}
                            value={f.values[i]}
                            onChange={(e) => setFilterValue(f.id, i, Number(e.target.value))}
                            style={{ ...panelInputStyle, width: 74 }}
                          />
                          {spec.unit && (
                            <span style={{ color: TEXT_FAINT, fontSize: "0.72rem" }}>{spec.unit}</span>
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
                    {filterLabel(def, query.subject)}
                  </span>
                  {def.operands.map((spec, i) => (
                    <input
                      key={i}
                      type="number"
                      aria-label={`${f.id} ${spec.label}`}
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
                aria-label="Choose a filter"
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
                    {filterLabel(f, query.subject)}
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
            <SectionLabel>Action</SectionLabel>
            <select
              aria-label="Action"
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
                  {a.label}
                </option>
              ))}
            </select>

            {action?.operand && (
              <div style={{ alignItems: "center", display: "flex", gap: 6, marginTop: 8 }}>
                <span style={{ color: TEXT_DIM, fontSize: "0.72rem", flex: 1 }}>
                  {action.operand.label}
                </span>
                <input
                  type="number"
                  aria-label={action.operand.label}
                  min={action.operand.min}
                  max={action.operand.max}
                  value={query.actionValue}
                  onChange={(e) => setQuery((q) => ({ ...q, actionValue: Number(e.target.value) }))}
                  style={{ ...panelInputStyle, width: 88 }}
                />
                {action.operand.unit && (
                  <span style={{ color: TEXT_FAINT, fontSize: "0.72rem" }}>{action.operand.unit}</span>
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
              <div style={{ color: PINK, fontSize: "0.72rem" }}>{error}</div>
            ) : (
              <div style={{ color: TEXT_COLOR, fontSize: "0.75rem" }}>
                <b style={{ color: CYAN }}>{tally.matched}</b> of {bodies.length}{" "}
                {subjectMeta.plural} matched · <b>{tally.changed}</b> will change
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
                  <div style={{ color: TEXT_FAINT, marginTop: 4 }}>Checking with the server…</div>
                )}
                {/* Matched minus changed minus skipped has no single explanation: a
                    body already carrying the automation, one aimed at itself and one
                    with no target all land in it. The counts above say how many will
                    change; guessing a reason for the rest is how this line used to
                    claim an empty galaxy for a batch that was simply already applied. */}
                {serverTally?.truncated && (
                  <div style={{ color: TEXT_FAINT, marginTop: 4 }}>
                    Counted the first {PREVIEW_SCAN_LIMIT.toLocaleString()} {subjectMeta.plural}; the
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
          title="Command Center"
          detail={pending.detail}
          confirmLabel="Confirm"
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
