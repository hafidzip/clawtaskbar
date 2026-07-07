/**
 * TaskBarAgent.tsx — bitecs + PixiJS edition
 *
 * Performance strategy:
 *   • All 150 agents live as ECS entities; position/animation in SOA typed arrays.
 *   • A single PixiJS ParticleContainer renders every sprite in one GPU draw call.
 *   • The HTML overlay (speech bubbles, name tags, click targets) is a separate
 *     <div> layer that reads positions from a shared Float32Array written every
 *     tick via rAF — no React state for positions = no per-frame re-renders.
 *   • React state is only triggered by semantic changes: streaming status,
 *     agent list changes, hover, bubble open/close.
 */

import {
    useState, useEffect, useRef, useMemo, useCallback, memo
} from 'react';
import type { RefObject } from 'react';
import { X } from 'lucide-react';
import { Application, extend } from '@pixi/react';
import { Container, Graphics, Sprite } from 'pixi.js';
import {
    useAvailableAgents,
    usePython,
    usePythonEvent,
    useGlobal,
    generateIdFromString,
    type IAgent,
} from './index';
import { useDatabaseImpl } from './components/useDatabase';
import { plainToBlocks } from './components/composer';
import clsx from 'clsx';
import { AgentPixiLayer } from './AgentPixiLayer';
import type { AgentRecord, AgentLayerHandle } from './AgentPixiLayer';

extend({ Container, Graphics, Sprite });

// ─── Character registry (kept for name resolution) ────────────────────────────

interface CharacterDefinition {
    id: string; name: string; path: string;
    walkFramesCount: number; attackFramesCount: number;
    scale: number; speedMultiplier: number;
}

const CHARACTER_REGISTRY: Record<string, CharacterDefinition> = {
    villager: {
        id: 'villager', name: 'Villager', path: '/villager',
        walkFramesCount: 8, attackFramesCount: 8,
        scale: 1.0, speedMultiplier: 1.0,
    }
};



// ─── Streaming watcher (invisible React node, one per real agent) ─────────────

const StreamingWatcher = memo(function StreamingWatcher({
    agentId,
    onStreamingChange,
}: {
    agentId: string;
    onStreamingChange: (id: string, streaming: boolean) => void;
}) {
    const tbName = generateIdFromString(agentId + '/' + 'message_state');
    const [messageState] = useDatabaseImpl<any>(tbName, {
        initialValue: { isStreaming: false },
    });

    const isStreaming = !!messageState?.isStreaming;

    useEffect(() => {
        onStreamingChange(agentId, isStreaming);
    }, [agentId, isStreaming, onStreamingChange]);

    return null;
});

// ─── Speech bubble + name tag overlay for one agent ──────────────────────────

const ATTACK_PREFIXES = ['Working on', 'Processing', 'Executing', 'Handling', 'Running'];

interface AgentBubbleProps {
    agentIdx:    number;
    agent:       AgentRecord;
    isStreaming: boolean;
    posRef:      RefObject<Float32Array>;
    onNavigate:  () => void;
}

const AgentBubble = memo(function AgentBubble({
    agentIdx, agent, isStreaming, posRef, onNavigate,
}: AgentBubbleProps) {
    const [isHovered,     setIsHovered]     = useState(false);
    const [showBubble,    setShowBubble]    = useState(false);
    const [userDismissed, setUserDismissed] = useState(false);
    const [isExpanded,    setIsExpanded]    = useState(false);
    const [prefixIndex,   setPrefixIndex]   = useState(0);

    // Positioned via rAF — not React state
    const divRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        let rafId: number;
        const sync = () => {
            const x = posRef.current[agentIdx] ?? 0;
            if (divRef.current) {
                divRef.current.style.transform = `translateX(${x - 22}px)`;
            }
            rafId = requestAnimationFrame(sync);
        };
        rafId = requestAnimationFrame(sync);
        return () => cancelAnimationFrame(rafId);
    }, [agentIdx, posRef]);

    // Bubble lifecycle driven by isStreaming
    const prefixTimer = useRef<ReturnType<typeof setInterval>  | null>(null);
    const autoClose   = useRef<ReturnType<typeof setTimeout>   | null>(null);

    useEffect(() => {
        if (isStreaming) {
            setPrefixIndex(0);
            setShowBubble(true);
            prefixTimer.current = setInterval(
                () => setPrefixIndex(p => (p + 1) % ATTACK_PREFIXES.length),
                2200,
            );
        } else {
            setShowBubble(false);
            if (prefixTimer.current) { clearInterval(prefixTimer.current); prefixTimer.current = null; }
        }
        return () => { if (prefixTimer.current) clearInterval(prefixTimer.current); };
    }, [isStreaming]);

    // Auto-close after 6 s when not hovered
    useEffect(() => {
        if (autoClose.current) { clearTimeout(autoClose.current); autoClose.current = null; }
        if (showBubble && !isHovered) {
            autoClose.current = setTimeout(() => setShowBubble(false), 6000);
        }
        return () => { if (autoClose.current) clearTimeout(autoClose.current); };
    }, [showBubble, isHovered]);

    // Re-show on hover
    useEffect(() => {
        if (isHovered && !userDismissed && isStreaming) setShowBubble(true);
        else if (!isStreaming) setShowBubble(false);
    }, [isHovered, isStreaming, userDismissed]);

    const truncatedQuery = useMemo(() => {
        const q = (agent as any).query || 'task';
        return q.length > 32 ? q.slice(0, 32) + '...' : q;
    }, [(agent as any).query]);

    const isDummy = agent.id?.startsWith('dummy-') ?? false;
    const zIndex  = isExpanded ? 200 : isHovered ? 100 : 10;

    return (
        <div
            ref={divRef}
            className="absolute bottom-9 pointer-events-auto"
            style={{
                width: 44,
                height: 44,
                left: 0,
                willChange: 'transform',
                zIndex,
                cursor: isDummy ? 'default' : 'pointer',
            }}
            onMouseEnter={() => setIsHovered(true)}
            onMouseLeave={() => { setIsHovered(false); setUserDismissed(false); setIsExpanded(false); }}
            onClick={() => { if (!isDummy) onNavigate(); }}
            data-tauri-cursor-region="true"
        >
            {/* Name tag */}
            {isHovered && (
                <div
                    className="absolute left-5 bottom-9 bg-zinc-900/90 text-zinc-100 px-2 py-0.5 rounded-md text-[9px] font-semibold border border-zinc-800/70 backdrop-blur-sm shadow-md whitespace-nowrap z-50"
                    style={{ transform: 'translateX(-50%)' }}
                    data-tauri-cursor-region="true"
                >
                    {agent.name || 'ChadBot'}
                </div>
            )}

            {/* Speech bubble */}
            {showBubble && (
                isExpanded ? (
                    <div
                        className="z-50 min-w-[220px] max-w-[320px] rounded-2xl p-3 border-amber-500/30 bg-gradient-to-br from-zinc-900/98 to-black/98 shadow-[0_10px_30px_rgba(0,0,0,0.6),0_0_20px_rgba(245,158,11,0.08)] absolute left-5 bottom-[50px] text-zinc-100 border backdrop-blur-md flex items-start gap-2 whitespace-normal transition-all duration-300 ease-out"
                        style={{ transform: 'translateX(-50%)', cursor: 'pointer' }}
                        onClick={e => { e.stopPropagation(); setIsExpanded(false); }}
                        data-tauri-cursor-region="true"
                    >
                        <div className="flex flex-col gap-1 w-full text-left">
                            <div className="flex items-center justify-between border-b border-zinc-800/60 pb-1 mb-1.5">
                                <span className="text-[10px] font-bold text-zinc-300 tracking-wide">
                                    {agent.name || 'Agent'}
                                </span>
                                {isStreaming && (
                                    <span className="flex h-1.5 w-1.5 relative">
                                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                                        <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-emerald-500"></span>
                                    </span>
                                )}
                            </div>
                            <span className="text-zinc-200 leading-relaxed font-medium text-[11px] break-words">
                                {(agent as any).query || 'task'}
                            </span>
                        </div>
                        {isHovered && (
                            <button
                                onClick={e => {
                                    e.stopPropagation();
                                    setShowBubble(false);
                                    setUserDismissed(true);
                                    setIsHovered(false);
                                    setIsExpanded(false);
                                }}
                                className="shrink-0 -mt-0.5 p-0.5 rounded-full text-zinc-500 hover:text-zinc-100 hover:bg-zinc-800 transition-colors cursor-pointer self-start"
                                style={{ lineHeight: 0 }}
                                data-tauri-cursor-region="true"
                            >
                                <X size={10} strokeWidth={2.5} />
                            </button>
                        )}
                        <div className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-2 h-2 rotate-45 border-r border-b bg-black border-amber-500/20" />
                    </div>
                ) : (
                    <div
                        className="z-40 absolute left-5 bottom-[50px] bg-zinc-950/95 dark:bg-black/95 text-zinc-100 border border-zinc-800/80 px-3 py-1.5 rounded-xl shadow-2xl text-[10px] font-medium backdrop-blur-md flex items-center gap-1.5 min-w-[150px] whitespace-normal"
                        style={{ transform: 'translateX(-50%)', cursor: 'pointer' }}
                        onClick={e => { e.stopPropagation(); setIsExpanded(true); }}
                        data-tauri-cursor-region="true"
                    >
                        <span className="text-amber-400 shrink-0">{ATTACK_PREFIXES[prefixIndex]}…</span>
                        <span className="opacity-80 transition-all truncate max-w-[140px]">
                            {truncatedQuery}
                        </span>
                        {isHovered && (
                            <button
                                onClick={e => {
                                    e.stopPropagation();
                                    setShowBubble(false);
                                    setUserDismissed(true);
                                    setIsHovered(false);
                                    setIsExpanded(false);
                                }}
                                className="shrink-0 ml-0.5 p-0.5 rounded-full text-zinc-500 hover:text-zinc-100 hover:bg-zinc-700/60 transition-colors cursor-pointer"
                                style={{ lineHeight: 0 }}
                                data-tauri-cursor-region="true"
                            >
                                <X size={10} strokeWidth={2.5} />
                            </button>
                        )}
                        <div className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-2 h-2 bg-zinc-950 dark:bg-black border-r border-b border-zinc-800 rotate-45" />
                    </div>
                )
            )}
        </div>
    );
});

// ─── Task fetching hook ───────────────────────────────────────────────────────

function useAvailableTasks() {
    const { pyInvoke } = usePython();
    const workspace    = 'global';
    const { agents }   = useAvailableAgents();
    const [tasks,   setTasks]   = useState<IAgent[]>([]);
    const [isLoading, setLoading] = useState(true);

    const fetchTasks = useCallback(async (cancelledRef?: { current: boolean }) => {
        try {
            const res: any = await pyInvoke('sqlite', {
                db:      workspace,
                command: 'query',
                sql:     'SELECT id, metadata FROM tasks ORDER BY rowid DESC',
                params:  [],
            });
            if (cancelledRef?.current) return;

            const rows: any[] = res?.data ?? (Array.isArray(res) ? res : []);
            if (!Array.isArray(rows)) return;

            const list: IAgent[] = rows.map((row: any) => {
                try {
                    const m       = JSON.parse(row.metadata);
                    const agentId = m.agent || 'villager';
                    let agentName = 'ChadBot';

                    if (CHARACTER_REGISTRY[agentId.toLowerCase()]) {
                        agentName = CHARACTER_REGISTRY[agentId.toLowerCase()].name;
                    } else {
                        const found = agents.find((a: any) => a.id === agentId);
                        agentName = found?.name
                            || agentId.split('/').pop()?.split(':').shift()
                            || agentId;
                    }

                    let queryText = 'Task';
                    if (m.query) {
                        try {
                            const blocks = plainToBlocks(m.query);
                            queryText = blocks
                                .filter((b: any) => b.type === 'text')
                                .map((b: any) => b.value || '')
                                .join(' ').replace(/\s+/g, ' ').trim() || 'Task';
                        } catch { queryText = m.query; }
                    }

                    return {
                        id: row.id, name: agentName,
                        icon: m.icon || 'AlarmClockCheck',
                        timestamp: m.timestamp || 0,
                        agent: agentId, query: queryText,
                    };
                } catch {
                    return { id: row.id, name: 'Task', icon: null, timestamp: 0, agent: 'villager', query: 'Task' };
                }
            });

            if (!cancelledRef?.current) {
                setTasks(prev => {
                    if (
                        prev.length === list.length &&
                        prev.every((item, i) =>
                            item.id === list[i].id &&
                            item.name === list[i].name &&
                            (item as any).agent === (list[i] as any).agent &&
                            (item as any).query === (list[i] as any).query
                        )
                    ) return prev;
                    return list;
                });
            }
        } catch (e) {
            if (!cancelledRef?.current) console.error('Failed to load tasks:', e);
        } finally {
            if (!cancelledRef?.current) setLoading(false);
        }
    }, [pyInvoke, agents]);

    useEffect(() => {
        let active = true;
        pyInvoke('db_subscribe', { db: workspace, table: 'tasks' })
            .then(() => { if (active) fetchTasks(); })
            .catch(() => {});
        return () => {
            active = false;
            pyInvoke('db_unsubscribe', { db: workspace, table: 'tasks' }).catch(() => {});
        };
    }, [workspace, fetchTasks, pyInvoke]);

    usePythonEvent(`db_changed:${workspace}.tasks`, () => fetchTasks());
    usePythonEvent('task_disabled', () => fetchTasks());

    useEffect(() => {
        const t = setInterval(() => fetchTasks(), 3000);
        return () => clearInterval(t);
    }, [fetchTasks]);

    return { tasks, isLoading };
}

// ─── Root component ───────────────────────────────────────────────────────────

export default function TaskBarAgent() {
    const { tasks }    = useAvailableTasks();
    const containerRef = useRef<HTMLDivElement>(null);
    const [width, setWidth] = useState(1920);
    const [, setChatId] = useGlobal<string | null>('chatId', { initialValue: null });

    // Agent list: real tasks or 150 dummy patrollers for empty state
    const activeAgents: AgentRecord[] = useMemo(() => {
        if (!tasks || tasks.length === 0) {
            return Array.from({ length: 150 }, (_, i) => ({
                id:    `dummy-${i + 1}`,
                name:  `Patrolling Agent ${i + 1}`,
                agent: 'villager',
                query: `placeholder task ${i + 1}`,
            }));
        }
        return tasks as AgentRecord[];
    }, [tasks]);

    // Streaming state — updated by per-agent StreamingWatcher nodes
    const [streamingMap, setStreamingMap] = useState<Map<string, boolean>>(() => new Map());
    const handleStreamingChange = useCallback((id: string, streaming: boolean) => {
        setStreamingMap(prev => {
            if (prev.get(id) === streaming) return prev;
            const next = new Map(prev);
            next.set(id, streaming);
            return next;
        });
    }, []);

    const streamingSet = useMemo<Set<string>>(() => {
        const s = new Set<string>();
        streamingMap.forEach((v, k) => { if (v) s.add(k); });
        return s;
    }, [streamingMap]);

    // Cycle dummy agent streaming states randomly to simulate walk/attack/done states
    useEffect(() => {
        const dummyAgents = activeAgents.filter(a => a.id?.startsWith('dummy-'));
        if (dummyAgents.length === 0) return;

        const timeoutIds: Record<string, any> = {};

        dummyAgents.forEach(agent => {
            const id = agent.id!;
            const cycle = () => {
                const shouldStream = Math.random() > 0.6; // 40% chance of attacking
                setStreamingMap(prev => {
                    if (prev.get(id) === shouldStream) return prev;
                    const next = new Map(prev);
                    next.set(id, shouldStream);
                    return next;
                });
                const nextDelay = 10000 + Math.random() * 15000;
                timeoutIds[id] = setTimeout(cycle, nextDelay);
            };
            const firstDelay = 1000 + Math.random() * 5000;
            timeoutIds[id] = setTimeout(cycle, firstDelay);
        });

        return () => {
            Object.values(timeoutIds).forEach(clearTimeout);
        };
    }, [activeAgents]);

    const layerHandle = useRef<AgentLayerHandle>({
        positionsRef:   { current: new Float32Array(activeAgents.length) } as RefObject<Float32Array>,
        attackStateRef: { current: new Uint8Array(activeAgents.length) }   as RefObject<Uint8Array>,
        facingRef:      { current: new Uint8Array(activeAgents.length) }    as RefObject<Uint8Array>,
        eidsRef:        { current: new Uint32Array(activeAgents.length) }   as RefObject<Uint32Array>,
    }).current;

    // Only real (non-dummy) agents need streaming watchers
    const realAgentIds = useMemo(
        () => activeAgents
            .filter(a => !a.id?.startsWith('dummy-') && a.id)
            .map(a => a.id!),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [activeAgents.map(a => a.id).join(',')],
    );

    return (
        <div
            ref={containerRef}
            id="agent-floor"
            className="fixed bottom-0 left-0 w-full h-40 pointer-events-none z-50 overflow-visible"
        >
            {/* ── PixiJS canvas — transparent, pointer-events:none ───────── */}
            <div className="absolute inset-0 pointer-events-none" style={{ overflow: 'visible' }}>
                <Application
                    width={width}
                    height={160}
                    backgroundAlpha={0}
                    antialias={false}
                    preference="webgpu"
                    powerPreference="high-performance"
                >
                    <AgentPixiLayer
                        agents={activeAgents}
                        containerWidth={width}
                        layerHandle={layerHandle}
                        streamingSet={streamingSet}
                        onAgentClick={idx => {
                            const id = activeAgents[idx]?.id;
                            if (id && !id.startsWith('dummy-')) setChatId(id);
                        }}
                    />
                </Application>
            </div>

            {/* ── HTML overlay — bubbles + name tags, click targets ───────── */}
            <div className="absolute inset-0 pointer-events-none overflow-visible">
                {activeAgents.map((agent, i) => (
                    <AgentBubble
                        key={agent.id ?? i}
                        agentIdx={i}
                        agent={agent}
                        isStreaming={!!agent.id && streamingSet.has(agent.id)}
                        posRef={layerHandle.positionsRef as RefObject<Float32Array>}
                        onNavigate={() => { if (agent.id) setChatId(agent.id); }}
                    />
                ))}
            </div>

            {/* ── Streaming watchers — invisible, one per real agent ───────── */}
            {realAgentIds.map(id => (
                <StreamingWatcher
                    key={id}
                    agentId={id}
                    onStreamingChange={handleStreamingChange}
                />
            ))}
        </div>
    );
}
