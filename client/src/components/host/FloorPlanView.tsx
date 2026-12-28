import React, { useMemo, useState, useRef, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import type { Table, ActiveParty, TableShape } from '../../types/host.types';
import { getTableSize as getTableGridSize } from '../../types/host.types';
import { TABLE_VISUAL_SCALE } from '../floor-plan/floorPlanConstants';
import ThiingsIcon from '../common/ThiingsIcon';
import FloorPlanProgressRing from './FloorPlanProgressRing';
import FloorPlanHoverCard from './FloorPlanHoverCard';
import type { LiveState } from '../../utils/liveRoom';
import {
  getStatusStyle,
  hasPositionData,
  autoLayoutTables,
  renderChairs,
  renderPlates,
  type PartyInfo,
} from './floorPlanHelpers';

/** State colours of the live room: emerald / amber / red, never the action colour. */
const LIVE_COLOR: Record<LiveState, string> = {
  seated: '#059669',
  soon: '#D97706',
  late: '#DC2626',
  free: 'rgba(28,25,23,0.38)',
};
const LIVE_DOT: Record<LiveState, string> = {
  seated: 'bg-emerald-500',
  soon: 'bg-amber-500',
  late: 'bg-red-500',
  free: 'bg-transparent ring-1 ring-inset ring-stone-400',
};

export interface FloorPlanLive {
  /** A glass label on a table, keyed by table id. A table without one stays quiet. */
  labels: Record<string, { state: LiveState; text: string; short: string }>;
  /** The table whose card is open: it gets a ring in its state colour. */
  selectedId?: string | null;
}

interface FloorPlanViewProps {
  tables: Table[];
  activeParties?: ActiveParty[];
  onTableClick?: (table: Table) => void;
  compact?: boolean;
  /** Modo Serviço — salão escuro, mesas ocupadas brilham. */
  night?: boolean;
  /** One canvas per location (default) or the whole room on one canvas. */
  groupByLocation?: boolean;
  /**
   * The live room: a label on each table and a ring on the chosen one. The
   * hover card is off in this mode, because the room's own card replaces it,
   * and each table is a real button (keyboard and touch).
   */
  live?: FloorPlanLive;
}

/** The smallest a table may be drawn in the live room: a finger's width. */
const MIN_TABLE_PX = 40;

export default function FloorPlanView({
  tables,
  activeParties = [],
  onTableClick,
  compact = false,
  night = false,
  groupByLocation = true,
  live,
}: FloorPlanViewProps) {
  const { t } = useTranslation();
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState(680);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(entries => {
      for (const entry of entries) {
        const w = Math.floor(entry.contentRect.width);
        if (w > 0) setContainerWidth(w);
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // A plan wider than its frame (see MIN_TABLE_PX): bring the selected table
  // to the middle of the frame. Only the frame scrolls, never the page.
  const selectedId = live?.selectedId;
  useEffect(() => {
    if (!selectedId) return;
    const mark = containerRef.current?.querySelector<HTMLElement>('[data-live-selected]');
    const frame = mark?.closest<HTMLElement>('[data-plan-scroll]');
    if (!mark || !frame || frame.scrollWidth <= frame.clientWidth + 1) return;
    const target = mark.offsetLeft - frame.clientWidth / 2;
    frame.scrollLeft = Math.max(0, Math.min(target, frame.scrollWidth - frame.clientWidth));
  }, [selectedId, containerWidth]);

  const tablePartyMap = useMemo(() => {
    const map = new Map<string, PartyInfo>();
    activeParties.forEach(party => {
      (party.tables || []).forEach(tid => {
        map.set(tid, {
          // customer_name is typed string but the payload is untrusted — a
          // null name would crash `guestName.split(' ')` and white-screen the
          // whole SVG. Coerce here so PartyInfo.guestName stays an honest string.
          guestName: party.customer_name || '',
          partySize: party.party_size,
          isVIP: party.is_vip,
          specialOccasion: party.special_occasion,
          timeElapsed: party.time_elapsed_minutes || 0,
          timeRemaining: party.time_remaining_minutes || 0,
          isOverdue: party.is_overdue || false,
          seatedAt: party.seated_at || '',
        });
      });
    });
    return map;
  }, [activeParties]);

  const tablesByLocation = useMemo(() =>
    tables.reduce((acc, t) => {
      const loc = groupByLocation ? (t.location || 'Main') : 'all';
      (acc[loc] ??= []).push(t);
      return acc;
    }, {} as Record<string, Table[]>),
  [tables, groupByLocation]);

  if (tables.length === 0) {
    return (
      <div className="text-center py-12">
        <div className="w-16 h-16 mx-auto mb-4 bg-soft-gray rounded-2xl flex items-center justify-center">
          <ThiingsIcon name="layout-grid" pxSize={28} />
        </div>
        <p className="font-semibold text-deep-charcoal">{t('settings.noTablesTitle', 'No tables configured')}</p>
        <p className="text-sm text-stone-gray mt-1">
          {t('settings.noTablesDescription', 'Add tables to start receiving reservations and managing your floor.')}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5" ref={containerRef}>
      {Object.entries(tablesByLocation).map(([location, locTables]) => {
        const useAuto = !hasPositionData(locTables);
        // The live room draws on a wider canvas on a phone (460 against 380):
        // three tables fit per row, so the room is a third shorter. The tables
        // stay well over 40 px, and the labels are HTML, so they do not shrink.
        const canvasWidth = Math.max(live ? 460 : 380, containerWidth - 32);
        // The live room hangs a label on the lower edge of each table: a wider
        // gap keeps the next row's chairs out of it.
        const layout = useAuto ? autoLayoutTables(locTables, canvasWidth, live ? 44 : 32) : null;

        let manualPos: { table: Table; x: number; y: number; w: number; h: number }[] = [];
        let manualBounds = { width: 0, height: 0 };
        if (!useAuto) {
          // Same geometry as the editor (FloorPlanCanvas): each table fills its
          // grid footprint x TABLE_VISUAL_SCALE, centred on its cells. This
          // view used fixed sizes (84-160 px) on a 40-px cell, up to 2.5x the
          // footprint the owner laid out, so neighbours overlapped on the
          // dashboard while the Mesas page looked right (audit 2026-11-16).
          // A larger cell keeps the tiles about as big as before.
          const CELL_D = compact ? 52 : 64;
          const pad = Math.ceil(CELL_D * (TABLE_VISUAL_SCALE - 1)) + 16;
          let mx = 0, my = 0;
          manualPos = locTables.map(t => {
            const shape = (t.shape?.toLowerCase() || 'round') as TableShape;
            const grid = getTableGridSize(shape, t.capacity || 2);
            const fw = grid.width * CELL_D;
            const fh = grid.height * CELL_D;
            const w = fw * TABLE_VISUAL_SCALE;
            const h = fh * TABLE_VISUAL_SCALE;
            const x = pad + (t.position_x || 0) * CELL_D - (w - fw) / 2;
            const y = pad + (t.position_y || 0) * CELL_D - (h - fh) / 2;
            mx = Math.max(mx, x + w);
            my = Math.max(my, y + h);
            return { table: t, x, y, w, h };
          });
          manualBounds = { width: mx + pad, height: my + pad };
        }

        const positions = useAuto ? layout!.positions : manualPos;
        const svgW = useAuto ? layout!.totalWidth : manualBounds.width;
        const svgH = useAuto ? layout!.totalHeight : manualBounds.height;
        // A layout the owner placed by hand is as wide as they made it. Squeezed
        // into a phone it drew tables 26 px wide, under their own label
        // (measured live, 28/12/2026). The live room keeps the smallest table
        // at MIN_TABLE_PX and lets the plan scroll sideways inside its frame;
        // the page itself does not scroll.
        const smallestSide = positions.reduce((min, p) => Math.min(min, p.w, p.h), Infinity);
        const planMinWidth = live && !useAuto && Number.isFinite(smallestSide) && smallestSide > 0
          ? Math.max(280, Math.min(svgW, Math.ceil((svgW * MIN_TABLE_PX) / smallestSide)))
          : 280;
        const hoveredPos = live ? undefined : positions.find(p => p.table.id === hoveredId);
        const selectedPos = live?.selectedId ? positions.find(p => p.table.id === live.selectedId) : undefined;

        // Warm Glass: zonas externas em âmbar, internas em stone — nada
        // fora da paleta (o arco-íris antigo era herança do tema Nordic).
        const locationColors: Record<string, string> = {
          'Indoor': '#706A65', 'Patio': '#D97706', 'Bar': '#9F1239', 'Main': '#706A65',
        };
        const dotColor = locationColors[location] || '#706A65';

        return (
          <div key={location}>
            {groupByLocation && <div className="flex items-center gap-3 mb-4 mt-2">
              <div className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ backgroundColor: dotColor }} />
              <span className="text-sm font-semibold text-deep-charcoal">{t(`floorPlan.location.${location.toLowerCase()}`, location)}</span>
              <span className="text-xs bg-soft-gray text-muted-stone px-2 py-0.5 rounded-full font-medium flex-shrink-0">
                {locTables.length} {locTables.length === 1 ? t('floorPlan.table', 'table') : t('floorPlan.tables', 'tables')}
              </span>
              <div className="flex-1 h-px bg-border-gray" />
            </div>}

            <div
              className={`rounded-2xl overflow-hidden border ${night ? 'border-white/10' : 'border-border-gray bg-white'}`}
              style={{ maxWidth: '100%', overflowX: 'auto', ...(night ? { backgroundColor: '#221E1B' } : {}) }}
              data-plan-scroll
            >
              <div className="relative" style={{ minWidth: planMinWidth }}>
              <svg
                width="100%"
                viewBox={`0 0 ${svgW} ${svgH}`}
                className="block"
                // In the live room the labels sit over the SVG by percentage, so
                // the SVG must keep its own aspect ratio: no minimum height.
                style={live ? { maxWidth: '100%' } : { minHeight: compact ? 160 : 220, minWidth: 280, maxWidth: '100%' }}
              >
                <defs>
                  <pattern id={`fpDots-${location}`} patternUnits="userSpaceOnUse" width="20" height="20">
                    <circle cx="10" cy="10" r="0.75" fill="#B5ADA4" opacity="0.28" />
                  </pattern>
                  <pattern id={`fpGrid-${location}`} patternUnits="userSpaceOnUse" width="40" height="40">
                    <path d="M 40 0 L 0 0 0 40" fill="none" stroke="#C8C0B6" strokeWidth="0.4" opacity="0.5" />
                  </pattern>
                  <filter id={`fpShad-${location}`} x="-8%" y="-8%" width="116%" height="124%">
                    <feDropShadow dx="0" dy="1.5" stdDeviation="3" floodColor="#7A6E65" floodOpacity="0.09" />
                  </filter>
                  <filter id={`fpShadHov-${location}`} x="-12%" y="-12%" width="124%" height="136%">
                    <feDropShadow dx="0" dy="3" stdDeviation="6" floodColor="#7A6E65" floodOpacity="0.15" />
                  </filter>
                  {/* Modo Serviço: mesas ocupadas brilham no salão escuro */}
                  <filter id={`fpGlow-${location}`} x="-40%" y="-40%" width="180%" height="180%">
                    <feDropShadow dx="0" dy="0" stdDeviation="9" floodColor="#9F1239" floodOpacity="0.5" />
                  </filter>
                  {positions.map(({ table }) => (
                    <radialGradient key={`rg-${table.id}`} id={`rg-${table.id}`} cx="40%" cy="35%" r="65%">
                      <stop offset="0%" stopColor="white" stopOpacity="0.35" />
                      <stop offset="100%" stopColor="white" stopOpacity="0" />
                    </radialGradient>
                  ))}
                  <style>
                    {`
                      @keyframes fpLinkDash {
                        to {
                          stroke-dashoffset: -10;
                        }
                      }
                    `}
                  </style>
                </defs>

                <rect width="100%" height="100%" fill={night ? '#221E1B' : '#F8F5F0'} />
                {!night && <rect width="100%" height="100%" fill={`url(#fpGrid-${location})`} />}
                <rect width="100%" height="100%" fill={`url(#fpDots-${location})`} opacity={night ? 0.35 : 1} />

                {/* Joinable connector lines */}
                {(() => {
                  const links: React.ReactElement[] = [];
                  const processedPairs = new Set<string>();
                  const posMap = new Map(positions.map(p => [p.table.id, p]));
                  positions.forEach(pos => {
                    const t = pos.table;
                    if (!t.is_joinable || !t.joinable_with?.length) return;
                    t.joinable_with.forEach(linkedId => {
                      const pairKey = [t.id, linkedId].sort().join('-');
                      if (processedPairs.has(pairKey)) return;
                      processedPairs.add(pairKey);
                      const linkedPos = posMap.get(linkedId);
                      if (!linkedPos) return;
                      links.push(
                        <line key={pairKey}
                          x1={pos.x + pos.w / 2} y1={pos.y + pos.h / 2}
                          x2={linkedPos.x + linkedPos.w / 2} y2={linkedPos.y + linkedPos.h / 2}
                          stroke="#9F1239" strokeWidth="2" strokeDasharray="6,4" opacity="0.4"
                          strokeLinecap="round" style={{ animation: 'fpLinkDash 1.5s linear infinite' }} />,
                      );
                    });
                  });
                  return links;
                })()}

                {/* The chosen table: a ring in its state colour ties it to its card. */}
                {selectedPos && (() => {
                  const { table, x, y, w, h } = selectedPos;
                  const state = live?.labels[table.id]?.state ?? 'free';
                  const c = LIVE_COLOR[state];
                  const shape = table.shape?.toLowerCase() || 'round';
                  const round = shape === 'round' || shape === 'circle';
                  const common = {
                    fill: 'none', stroke: c, strokeWidth: 1.5,
                    strokeDasharray: state === 'free' ? '5 4' : undefined,
                  };
                  return (
                    <g key={`sel-${table.id}`} data-live-ring={state} pointerEvents="none">
                      {round ? (
                        <>
                          <circle cx={x + w / 2} cy={y + h / 2} r={w / 2 + 21} fill={c} opacity={0.08} />
                          <circle cx={x + w / 2} cy={y + h / 2} r={w / 2 + 17} {...common} />
                        </>
                      ) : (
                        <>
                          <rect x={x - 19} y={y - 19} width={w + 38} height={h + 38} rx={26} fill={c} opacity={0.08} />
                          <rect x={x - 15} y={y - 15} width={w + 30} height={h + 30} rx={22} {...common} />
                        </>
                      )}
                    </g>
                  );
                })()}

                {/* Tables */}
                {positions.map(({ table, x, y, w, h }) => {
                  const st = getStatusStyle(table.status, night);
                  const shape = table.shape?.toLowerCase() || 'round';
                  const isRound = shape === 'round' || shape === 'circle';
                  const cx = x + w / 2;
                  const cy = y + h / 2;
                  const party = tablePartyMap.get(table.id);
                  const isHovered = table.id === hoveredId;
                  const isOccupied = table.status?.toLowerCase() === 'occupied';
                  const ringR = Math.max(w, h) / 2 + 11;
                  const glassFilter = night
                    ? (isOccupied ? `url(#fpGlow-${location})` : undefined)
                    : (isHovered ? `url(#fpShadHov-${location})` : `url(#fpShad-${location})`);

                  return (
                    <g
                      key={table.id}
                      data-table-box={`${x},${y},${w},${h}`}
                      className="cursor-pointer focus:outline-none focus-visible:[&>*:last-child]:stroke-deep-charcoal"
                      {...(live ? {
                        role: 'button',
                        tabIndex: 0,
                        'aria-pressed': live.selectedId === table.id,
                        'aria-label': `${t('floorPlan.tableLabel', 'Table')} ${table.table_number}${live.labels[table.id] ? `, ${live.labels[table.id].text}` : ''}`,
                        onKeyDown: (e: React.KeyboardEvent) => {
                          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onTableClick?.(table); }
                        },
                      } : {})}
                      onClick={() => onTableClick?.(table)}
                      onMouseEnter={() => setHoveredId(table.id)}
                      onMouseLeave={() => setHoveredId(null)}
                      filter={glassFilter}
                    >
                      {/* In the live room the label says how long: no second clock. */}
                      {isOccupied && party && !live && (
                        <FloorPlanProgressRing cx={cx} cy={cy} radius={ringR} party={party} />
                      )}

                      {renderChairs(cx, cy, w, h, table.capacity || 2, shape, st.chairFill)}

                      {isRound ? (
                        <>
                          <circle cx={cx} cy={cy} r={w / 2} fill={st.fill} stroke={st.stroke} strokeWidth={2} strokeDasharray={st.dash} />
                          {!isOccupied && <circle cx={cx} cy={cy} r={w / 2} fill={`url(#rg-${table.id})`} />}
                        </>
                      ) : shape === 'booth' ? (
                        <>
                          <rect x={x} y={y} width={w} height={h} rx={13} fill={st.fill} stroke={st.stroke} strokeWidth={2} strokeDasharray={st.dash} />
                          {!isOccupied && <rect x={x + 3} y={y + 3} width={w - 6} height={h / 3} rx={7} fill="white" opacity={night ? 0.06 : 0.25} />}
                        </>
                      ) : (
                        <>
                          <rect x={x} y={y} width={w} height={h} rx={12} fill={st.fill} stroke={st.stroke} strokeWidth={2} strokeDasharray={st.dash} />
                          {!isOccupied && <rect x={x + 3} y={y + 3} width={w - 6} height={h / 3} rx={7} fill="white" opacity={night ? 0.06 : 0.25} />}
                        </>
                      )}

                      {/* Pratos = convidados sentados. É a diferença entre um
                          diagrama e um salão de verdade. */}
                      {isOccupied && party &&
                        renderPlates(cx, cy, w, h, Math.min(party.partySize, table.capacity || party.partySize), shape, st.plateFill)}

                      <text x={cx} y={isOccupied && party ? cy - 6 : cy - 2}
                        textAnchor="middle" dominantBaseline="middle"
                        fill={st.text} fontSize={20} fontWeight={400}
                        fontFamily="'Coconat','Iowan Old Style',Georgia,serif">
                        {table.table_number}
                      </text>

                      <text x={cx} y={isOccupied && party ? cy + 12 : cy + 14}
                        textAnchor="middle" dominantBaseline="middle"
                        fill={st.text} fontSize={11} opacity={isOccupied ? 0.85 : 0.55}
                        fontFamily="'Helvetica Neue',Geist,Helvetica,Arial,system-ui,sans-serif">
                        {isOccupied && party
                          ? party.guestName.split(' ')[0].substring(0, 9)
                          : `${table.capacity} ${t('floorPlan.seats', 'seats')}`}
                      </text>

                      {party?.isVIP && (
                        <g transform={`translate(${x + w - 1}, ${y + 1})`}>
                          <circle r={9} fill="#B45309" />
                          <path
                            transform="translate(-5.5, -5.5) scale(0.46)"
                            d="M12 2l2.9 6.3 6.9.8-5.1 4.7 1.4 6.8L12 17.3 5.9 20.6l1.4-6.8L2.2 9.1l6.9-.8z"
                            fill="#fff"
                          />
                        </g>
                      )}

                      {table.is_joinable && table.joinable_with?.length > 0 && (
                        <g transform={`translate(${x + 1}, ${y + 1})`}>
                          <circle r={9} fill="#9F1239" opacity={0.9} />
                          <path
                            transform="translate(-5, -5) scale(0.42)"
                            d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71 M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"
                            fill="none" stroke="#fff" strokeWidth={2.4} strokeLinecap="round"
                          />
                        </g>
                      )}

                      {isRound ? (
                        <circle cx={cx} cy={cy} r={ringR + 6} fill="transparent" />
                      ) : (
                        <rect x={x - 14} y={y - 14} width={w + 28} height={h + 28} rx={16} fill="transparent" />
                      )}
                    </g>
                  );
                })}

                {hoveredPos && (
                  <FloorPlanHoverCard
                    table={hoveredPos.table}
                    party={tablePartyMap.get(hoveredPos.table.id)}
                    x={hoveredPos.x}
                    y={hoveredPos.y}
                    w={hoveredPos.w}
                    h={hoveredPos.h}
                    svgW={svgW}
                    allTables={locTables}
                  />
                )}
              </svg>
              {live && (
                <div className="pointer-events-none absolute inset-0" aria-hidden="true">
                  {selectedPos && (
                    <span data-live-selected className="absolute top-0 h-0 w-0" style={{ left: `${((selectedPos.x + selectedPos.w / 2) / svgW) * 100}%` }} />
                  )}
                  {positions.map(({ table, x, y, w, h }) => {
                    const label = live.labels[table.id];
                    if (!label) return null;
                    return (
                      <span
                        key={table.id}
                        data-live-label={label.state}
                        // At night the page turns its text light: the label goes dark with it.
                        // Inside a panel on a phone the plan is under 330 px: a smaller label keeps neighbours apart.
                        className={`absolute inline-flex -translate-x-1/2 -translate-y-1/2 items-center whitespace-nowrap rounded-full border font-medium leading-none text-deep-charcoal ${containerWidth < 330 ? 'h-5 gap-1 px-2 text-[10px]' : 'h-6 gap-1.5 px-2.5 text-[11px]'} shadow-[0_1px_2px_rgba(28,25,23,0.06),0_4px_12px_rgba(28,25,23,0.10)] backdrop-blur-md ${night ? 'border-white/15 bg-stone-900/80' : 'border-white/70 bg-white/80'}`}
                        style={{ left: `${((x + w / 2) / svgW) * 100}%`, top: `${((y + h) / svgH) * 100}%` }}
                      >
                        <i className={`h-1.5 w-1.5 flex-none rounded-full ${LIVE_DOT[label.state]}`} />
                        <span className="sm:hidden">{label.short}</span>
                        <span className="hidden sm:inline">{label.text}</span>
                      </span>
                    );
                  })}
                </div>
              )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
