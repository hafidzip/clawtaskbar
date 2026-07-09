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
 *
 * Bubble visibility cap:
 *   • At most MAX_VISIBLE_BUBBLES (10) speech bubbles may be rendered at once.
 *   • A FIFO queue (bubbleQueueRef) in the root component tracks which agent
 *     indices currently "hold" a slot. When a new bubble wants to show and the
 *     queue is already full, the oldest holder is evicted directly via its own
 *     setState (registered in bubbleSettersRef) — no re-render of other agents.
 */

import {
    useState, useEffect, useRef, useMemo, useCallback, memo
} from 'react';
import type { RefObject } from 'react';
import { X, File as FileIcon, FileText, FileCode, Video, Volume2, GripVertical } from 'lucide-react';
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
import { plainToBlocks, type ContentBlock } from './components/composer';
import clsx from 'clsx';
import { AgentPixiLayer } from './AgentPixiLayer';
import type { AgentRecord, AgentLayerHandle } from './AgentPixiLayer';

extend({ Container, Graphics, Sprite });

// ─── Bubble visibility cap ─────────────────────────────────────────────────────

const MAX_VISIBLE_BUBBLES = 10;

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

const CODE_EXTS = new Set(['js', 'jsx', 'ts', 'tsx', 'py', 'java', 'c', 'cpp', 'h', 'css', 'html', 'json', 'xml', 'yaml', 'yml', 'go', 'rs', 'php', 'rb']);
const DOC_EXTS = new Set(['pdf', 'csv', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx']);
const VIDEO_EXTS = new Set(['mp4', 'mkv', 'avi', 'mov', 'webm']);
const AUDIO_EXTS = new Set(['mp3', 'wav', 'ogg', 'flac']);

function QueryContent({ query, collapsed = false }: { query: string; collapsed?: boolean }) {
    const blocks = useMemo<ContentBlock[]>(() => {
        try {
            return plainToBlocks(query);
        } catch {
            return [{ type: 'text', value: query }];
        }
    }, [query]);

    const renderedBlocks = useMemo(() => {
        if (!collapsed) return blocks;

        let totalTextLen = 0;
        const result: ContentBlock[] = [];
        let truncated = false;

        for (const block of blocks) {
            if (block.type === 'text') {
                if (truncated) continue;
                const val = block.value ?? '';
                if (totalTextLen + val.length > 25) {
                    result.push({
                        type: 'text',
                        value: val.slice(0, 25 - totalTextLen) + '...'
                    });
                    truncated = true;
                } else {
                    result.push(block);
                    totalTextLen += val.length;
                }
            } else {
                result.push(block);
            }
        }
        return result;
    }, [blocks, collapsed]);

    return (
        <span className={collapsed ? "inline-flex items-center gap-1 whitespace-nowrap overflow-hidden min-w-0" : "flex flex-wrap gap-1 items-center"}>
            {renderedBlocks.map((block, i) => {
                if (block.type === 'text') {
                    return <span key={i} className={collapsed ? "truncate min-w-0" : "whitespace-pre-wrap"}>{block.value}</span>;
                }
                const name = block.name ?? '';
                const url = block.url ?? '';
                const fileType = block.fileType ?? '';
                const isImage = !fileType || fileType.startsWith('image/');
                let preview: React.ReactNode;
                if (isImage) {
                    preview = (
                        <img
                            src={url}
                            alt={name}
                            draggable={false}
                            className={collapsed ? "h-3.5 w-3.5 object-cover rounded-sm border border-white/10 block shrink-0" : "h-4 w-4 object-cover rounded-sm border border-white/10 block shrink-0"}
                        />
                    );
                } else {
                    const ext = name.split('.').pop()?.toLowerCase() ?? '';
                    let IconComp: React.ElementType = FileIcon;
                    let strokeColor = '#9ca3af'; // zinc-400
                    if (fileType.startsWith('video/') || VIDEO_EXTS.has(ext)) {
                        IconComp = Video;
                        strokeColor = '#c084fc'; // purple-400
                    } else if (fileType.startsWith('audio/') || AUDIO_EXTS.has(ext)) {
                        IconComp = Volume2;
                        strokeColor = '#4ade80'; // green-400
                    } else if (DOC_EXTS.has(ext) || fileType === 'application/pdf' || fileType.includes('csv')) {
                        IconComp = FileText;
                        strokeColor = '#fb923c'; // orange-400
                    } else if (CODE_EXTS.has(ext)) {
                        IconComp = FileCode;
                        strokeColor = '#60a5fa'; // blue-400
                    }
                    preview = <IconComp color={strokeColor} width={collapsed ? 12 : 14} height={collapsed ? 12 : 14} className="shrink-0" />;
                }

                if (collapsed) {
                    return (
                        <span
                            key={i}
                            className="inline-flex items-center justify-center bg-white/5 border border-white/10 rounded-[4px] p-[2px] shrink-0"
                            title={name}
                        >
                            {preview}
                        </span>
                    );
                }

                return (
                    <span
                        key={i}
                        data-img="true"
                        data-url={url}
                        data-name={name}
                        data-source="taskbar-agent"
                        className="inline-flex align-baseline relative top-0.5 mx-[2px] items-center gap-1 bg-white/5 border border-white/10 rounded-[5px] p-[2px] pr-1.5 cursor-pointer text-zinc-300 hover:bg-white/10 transition-colors"
                        title={name}
                        onClick={e => {
                            e.stopPropagation();
                        }}
                    >
                        {preview}
                        <span className="text-[10px] font-medium truncate select-none max-w-[120px] text-zinc-200">
                            {name}
                        </span>
                    </span>
                );
            })}
        </span>
    );
}

// ─── Speech bubble + name tag overlay for one agent ──────────────────────────

const ATTACK_PREFIXES = ['Working on', 'Processing', 'Executing', 'Handling', 'Running'];

interface AgentBubbleProps {
    agentIdx: number;
    agent: AgentRecord;
    isStreaming: boolean;
    isEditing: boolean;
    posRef: RefObject<Float32Array>;
    attackStateRef: RefObject<Uint8Array>;
    onNavigate: () => void;
    /** Bubble slot queue — see MAX_VISIBLE_BUBBLES cap at top of file. */
    requestBubbleSlot: (agentIdx: number) => void;
    releaseBubbleSlot: (agentIdx: number) => void;
    registerBubbleSetter: (agentIdx: number, setter: ((v: boolean) => void) | null) => void;
    /** Marks this agent as hovered/unhovered so the queue never evicts it mid-hover. */
    setBubbleHovered: (agentIdx: number, hovered: boolean) => void;
}

const AgentBubble = memo(function AgentBubble({
    agentIdx, agent, isStreaming, isEditing, posRef, attackStateRef, onNavigate,
    requestBubbleSlot, releaseBubbleSlot, registerBubbleSetter, setBubbleHovered,
}: AgentBubbleProps) {
    const [isHovered, setIsHovered] = useState(false);
    const [showBubble, setShowBubble] = useState(false);
    const [userDismissed, setUserDismissed] = useState(false);
    const [isExpanded, setIsExpanded] = useState(false);
    const [prefixIndex, setPrefixIndex] = useState(0);
    const [currentState, setCurrentState] = useState<number>(0);
    // Gated by the parent's MAX_VISIBLE_BUBBLES queue. Starts true (no slot
    // held yet, so nothing to evict); flipped false only when the parent
    // evicts this agent's slot to make room for a newer bubble.
    const [hasSlot, setHasSlot] = useState(true);

    // Positioned via rAF — not React state
    const divRef = useRef<HTMLDivElement>(null);

    // Register this bubble's slot setter with the parent so it can be evicted
    // directly (no re-render of other agents), and release on unmount.
    useEffect(() => {
        registerBubbleSetter(agentIdx, setHasSlot);
        return () => {
            registerBubbleSetter(agentIdx, null);
            releaseBubbleSlot(agentIdx);
            setBubbleHovered(agentIdx, false);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [agentIdx, registerBubbleSetter, releaseBubbleSlot, setBubbleHovered]);

    useEffect(() => {
        let rafId: number;
        let lastState = 0;
        const sync = () => {
            const x = posRef.current[agentIdx] ?? 0;
            if (divRef.current) {
                divRef.current.style.transform = `translateX(${x - 22}px)`;
            }

            const state = attackStateRef.current[agentIdx] ?? 0;
            if (state !== lastState) {
                lastState = state;
                setCurrentState(state);
            }

            rafId = requestAnimationFrame(sync);
        };
        rafId = requestAnimationFrame(sync);
        return () => cancelAnimationFrame(rafId);
    }, [agentIdx, posRef, attackStateRef]);

    // Bubble lifecycle driven by currentState
    const prefixTimer = useRef<ReturnType<typeof setInterval> | null>(null);
    const autoClose = useRef<ReturnType<typeof setTimeout> | null>(null);

    useEffect(() => {
        if (currentState === 1) {
            setPrefixIndex(0);
            setShowBubble(true);
            setUserDismissed(false);
            setHasSlot(true);
            requestBubbleSlot(agentIdx);
            prefixTimer.current = setInterval(
                () => setPrefixIndex(p => (p + 1) % ATTACK_PREFIXES.length),
                2200,
            );
        } else if (currentState === 2) {
            if (prefixTimer.current) { clearInterval(prefixTimer.current); prefixTimer.current = null; }
            setShowBubble(true);
            setUserDismissed(false);
            setHasSlot(true);
            requestBubbleSlot(agentIdx);
        } else {
            setShowBubble(false);
            releaseBubbleSlot(agentIdx);
            if (prefixTimer.current) { clearInterval(prefixTimer.current); prefixTimer.current = null; }
        }
        return () => { if (prefixTimer.current) clearInterval(prefixTimer.current); };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [currentState, agentIdx, requestBubbleSlot, releaseBubbleSlot]);

    // Auto-close after 6 s when not hovered
    useEffect(() => {
        if (autoClose.current) { clearTimeout(autoClose.current); autoClose.current = null; }
        if (showBubble && !isHovered) {
            autoClose.current = setTimeout(() => {
                setShowBubble(false);
                releaseBubbleSlot(agentIdx);
            }, 6000);
        }
        return () => { if (autoClose.current) clearTimeout(autoClose.current); };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [showBubble, isHovered, agentIdx, releaseBubbleSlot]);

    // Re-show on hover
    useEffect(() => {
        const active = currentState === 1 || currentState === 2;
        if (isHovered && !userDismissed && active) {
            setShowBubble(true);
            setHasSlot(true);
            requestBubbleSlot(agentIdx);
        } else if (!active) {
            setShowBubble(false);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isHovered, currentState, userDismissed, agentIdx, requestBubbleSlot]);



    const isDummy = agent.id?.startsWith('dummy-') ?? false;
    const zIndex = isExpanded ? 200 : isHovered ? 100 : 10;
    // Final gate: even if lifecycle state says "should show", the queue may
    // have evicted this bubble's slot to make room for a newer one.
    const canRenderBubble = showBubble && hasSlot;

    return (
        <div
            ref={divRef}
            className={clsx('absolute bottom-9', isEditing ? 'pointer-events-none' : 'pointer-events-auto')}
            style={{
                width: 44,
                height: 44,
                left: 0,
                willChange: 'transform',
                zIndex,
                cursor: isEditing ? 'default' : 'pointer',
            }}
            onMouseEnter={() => { if (!isEditing) { setIsHovered(true); setBubbleHovered(agentIdx, true); } }}
            onMouseLeave={() => {
                if (!isEditing) {
                    setIsHovered(false);
                    setUserDismissed(false);
                    setIsExpanded(false);
                    setBubbleHovered(agentIdx, false);
                }
            }}
            onPointerDown={e => { if (!isEditing) e.stopPropagation(); }}
            onClick={() => { if (!isDummy && !isEditing) onNavigate(); }}
            data-tauri-cursor-region="true"
        >
            <style>{`
                @keyframes drawCheck {
                    to { stroke-dashoffset: 0; }
                }
                @keyframes scaleIn {
                    from { transform: translateX(-50%) scale(0.8); opacity: 0; }
                    to { transform: translateX(-50%) scale(1); opacity: 1; }
                }
                .animate-scale-in {
                    transform-origin: bottom center;
                    animation: scaleIn 0.35s cubic-bezier(0.34, 1.56, 0.64, 1) forwards;
                }
                .check-path-animated {
                    stroke-dasharray: 20;
                    stroke-dashoffset: 20;
                    animation: drawCheck 0.45s cubic-bezier(0.4, 0, 0.2, 1) 0.15s forwards;
                }
            `}</style>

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

            {/* Speech bubble — gated by both lifecycle state AND slot availability */}
            {canRenderBubble && (
                currentState === 2 ? (
                    <div
                        className="z-40 absolute left-5 bottom-[50px] bg-zinc-950/95 dark:bg-black/95 text-zinc-100 border border-zinc-800/80 px-3 py-1.5 rounded-xl shadow-2xl text-[10px] font-medium backdrop-blur-md flex items-center gap-1.5 whitespace-nowrap animate-scale-in"
                        style={{ transform: 'translateX(-50%)', cursor: 'pointer' }}
                        data-tauri-cursor-region="true"
                    >
                        {/* Animated Check icon */}
                        <div className="flex items-center justify-center bg-emerald-500/10 border border-emerald-500/20 rounded-full p-0.5 shrink-0">
                            <svg className="w-3.5 h-3.5 text-emerald-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={4}>
                                <path className="check-path-animated" strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                            </svg>
                        </div>

                        <span className="text-emerald-400 font-semibold">
                            Task Completed
                        </span>

                        <div className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-2 h-2 bg-zinc-950 dark:bg-black border-r border-b border-zinc-800 rotate-45" />
                    </div>
                ) : isExpanded ? (
                    <div
                        className="z-50 min-w-[200px] max-w-[280px] rounded-2xl pt-3 pb-3 pl-3 pr-7 border-amber-500/30 bg-gradient-to-br from-zinc-900/98 to-black/98 shadow-[0_10px_30px_rgba(0,0,0,0.6),0_0_20px_rgba(245,158,11,0.08)] absolute left-5 bottom-[50px] text-zinc-100 border backdrop-blur-md flex items-start gap-1.5 whitespace-normal transition-all duration-300 ease-out"
                        style={{ transform: 'translateX(-50%)' }}
                        data-tauri-cursor-region="true"
                    >
                        <div className="overflow-y-auto max-h-[120px] w-full text-left pr-1.5 text-zinc-200 leading-relaxed font-medium text-[11px] break-words">
                            {agent.rawQuery ? (
                                <QueryContent query={agent.rawQuery} />
                            ) : agent.query ? (
                                <QueryContent query={agent.query} />
                            ) : (
                                'task'
                            )}
                        </div>
                        {isHovered && (
                            <button
                                onClick={e => {
                                    e.stopPropagation();
                                    setShowBubble(false);
                                    setUserDismissed(true);
                                    setIsHovered(false);
                                    setIsExpanded(false);
                                    releaseBubbleSlot(agentIdx);
                                }}
                                className="absolute top-2 right-2 p-0.5 rounded-full text-zinc-500 hover:text-zinc-100 hover:bg-zinc-800 transition-colors cursor-pointer"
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
                        className="z-40 absolute left-5 bottom-[50px] bg-zinc-950/95 dark:bg-black/95 text-zinc-100 border border-zinc-800/80 pl-3 pr-7 py-1.5 rounded-xl shadow-2xl text-[10px] font-medium backdrop-blur-md flex items-center gap-1.5 min-w-[150px] whitespace-nowrap"
                        style={{ transform: 'translateX(-50%)', cursor: 'pointer' }}
                        onPointerDown={e => e.stopPropagation()}
                        onClick={e => { e.stopPropagation(); setIsExpanded(true); }}
                        data-tauri-cursor-region="true"
                    >
                        <span className="text-amber-400 shrink-0">{ATTACK_PREFIXES[prefixIndex]}…</span>
                        <span className="opacity-80 transition-all truncate max-w-[140px] flex items-center gap-1.5 overflow-hidden min-w-0">
                            <QueryContent query={agent.rawQuery || agent.query || 'task'} collapsed={true} />
                        </span>
                        {isHovered && (
                            <button
                                onClick={e => {
                                    e.stopPropagation();
                                    setShowBubble(false);
                                    setUserDismissed(true);
                                    setIsHovered(false);
                                    setIsExpanded(false);
                                    releaseBubbleSlot(agentIdx);
                                }}
                                className="absolute right-1.5 top-1/2 -translate-y-1/2 p-0.5 rounded-full text-zinc-500 hover:text-zinc-100 hover:bg-zinc-700/60 transition-colors cursor-pointer"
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
    const pyInvokeRef = useRef(pyInvoke);
    pyInvokeRef.current = pyInvoke
    const workspace = 'global';
    const [tasks, setTasks] = useState<IAgent[]>([]);
    const [mounted, setMounted] = useState(false);

    const fetchTasks = async () => {
        try {
            const res: any = await pyInvokeRef.current('sqlite', {
                db: workspace,
                command: 'query',
                sql: 'SELECT id, metadata FROM tasks ORDER BY rowid DESC',
                params: [],
            });

            const rows: any[] = res?.data ?? (Array.isArray(res) ? res : []);
            if (!Array.isArray(rows)) return;

            const agentRes: any = await pyInvokeRef.current('sqlite', {
                db: workspace,
                command: 'query',
                sql: 'SELECT id, metadata FROM agents ORDER BY rowid DESC',
                params: [],
            });

            const agentRows: any[] = agentRes?.data ?? (Array.isArray(agentRes) ? agentRes : []);
            if (!Array.isArray(agentRows)) return;
            let agents: any[] = [];
            agentRows.forEach((a: any) => {
                const m = JSON.parse(a.metadata);
                agents[a.id] = m;
            });
            console.warn("agentsObj", agents);

            const list: IAgent[] = rows.map((row: any) => {
                try {
                    const m = JSON.parse(row.metadata);
                    console.warn("metadata", m)
                    const agentId = m.agent || 'villager';
                    let agentName = 'ChadBot';

                    const found = agents[agentId];
                    console.warn(found)
                    agentName = found?.name
                        || agentId.split('/').pop()?.split(':').shift()
                        || agentId;

                    let queryText = 'Task';
                    let rawQuery = m.query || 'Task';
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
                        agent: agentId, query: queryText, rawQuery: rawQuery,
                    };
                } catch {
                    return { id: row.id, name: 'Task', icon: null, timestamp: 0, agent: 'villager', query: 'Task', rawQuery: 'Task' };
                }
            });
            setTasks(prev => {
                if (
                    prev.length === list.length &&
                    prev.every((item, i) =>
                        item.id === list[i].id &&
                        item.name === list[i].name &&
                        (item as any).agent === (list[i] as any).agent &&
                        (item as any).query === (list[i] as any).query &&
                        (item as any).rawQuery === (list[i] as any).rawQuery
                    )
                ) return prev;
                return list;
            });
        } catch (e) {
            console.error('Failed to load tasks:', e);
        }
    }


    useEffect(() => {
        let active = true;
        pyInvokeRef.current('db_subscribe', { db: workspace, table: 'tasks' })
            .then(() => { if (active) setTimeout(fetchTasks, 500); })
            .catch(() => { });

        return () => {
            active = false;
            pyInvokeRef.current('db_unsubscribe', { db: workspace, table: 'tasks' }).catch(() => { });
        };
    }, [mounted]);


    useEffect(() => {
        setMounted(true);
        window.addEventListener('agent-update', fetchTasks);
        return () => {
            setMounted(false);
            window.removeEventListener('agent-update', fetchTasks);
        };
    }, [pyInvoke]);

    usePythonEvent(`db_changed:${workspace}.tasks`, async () => await fetchTasks());
    usePythonEvent('task_disabled', async () => await fetchTasks());


    return { tasks };
}

// ─── Root component ───────────────────────────────────────────────────────────

export default function TaskBarAgent() {
    const containerRef = useRef<HTMLDivElement>(null);
    const [width, setWidth] = useState(600);

    const [chatId] = useGlobal<string | null>('chatId', { initialValue: null });
    const [agentId] = useGlobal<string | null>('agentId', { initialValue: null });
    const [showAgentsDialog, setShowAgentsDialog] = useGlobal<boolean>('showAgentsDialog', { initialValue: false })
    const showAgentsDialogRef = useRef(showAgentsDialog);
    showAgentsDialogRef.current = showAgentsDialog;

    const [showTaskDialog, setShowTaskDialog] = useGlobal('showTaskDialog', { initialValue: false })
    const showTaskDialogRef = useRef(showTaskDialog);
    showTaskDialogRef.current = showTaskDialog;

    const [isCreateTask, setIsCreateTask] = useGlobal('overlay-create-task', { initialValue: false });
    const [showAgentViz] = useDatabaseImpl<boolean>('showAgentViz', { initialValue: true })
    const isCreateTaskRef = useRef(isCreateTask);
    isCreateTaskRef.current = isCreateTask;



    const [_isEditing] = useGlobal('overlay-editing', { initialValue: false });
    const { tasks } = useAvailableTasks();
    const isEditing = _isEditing && showAgentViz && (chatId === null || agentId === null) && (!isCreateTaskRef.current && !showAgentsDialogRef.current && !showTaskDialogRef.current);


    // Dragging logic for the agent floor
    const [position, setPosition] = useState({ x: 0, y: 0 });

    const isDraggingRef = useRef(false);
    const dragStartRef = useRef({ x: 0, y: 0 });
    const positionRef = useRef(position);
    positionRef.current = position;

    const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
        if (e.button !== 0) return; // Only left click drag
        isDraggingRef.current = true;
        dragStartRef.current = {
            x: e.clientX - positionRef.current.x,
            y: e.clientY - positionRef.current.y,
        };
        e.currentTarget.setPointerCapture(e.pointerId);
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
        if (!isDraggingRef.current) return;
        const newX = e.clientX - dragStartRef.current.x;
        const newY = e.clientY - dragStartRef.current.y;

        setPosition({ x: newX, y: newY });
    };

    const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
        if (!isDraggingRef.current) return;
        isDraggingRef.current = false;
        e.currentTarget.releasePointerCapture(e.pointerId);
    };

    const [mounted, setMounted] = useState(false);
    useEffect(() => {
        setMounted(true);
        return () => {
            setMounted(false);
        };
    }, []);

    // Agent list: dummy patrollers when editing, real tasks when not editing
    const activeAgents: AgentRecord[] = useMemo(() => {
        if (isEditing) {
            return Array.from({ length: 25 }, (_, i) => ({
                id: `dummy-${i + 1}`,
                name: `Patrolling Agent ${i + 1}`,
                agent: 'villager',
                query: `placeholder task ${i + 1}`,
            }));
        }
        return tasks as AgentRecord[];
    }, [tasks, isEditing, mounted]);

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

    // When exiting editing mode, force a fresh streamingMap so streamingSet
    // gets a new reference. This is necessary because AgentPixiLayer resets
    // the ECS world and respawns all entities when activeAgents changes, but
    // the streaming sync effect inside AgentPixiLayer only re-runs when
    // streamingSet's reference changes — which won't happen if no streaming
    // state actually changed during editing. Without this, newly spawned real
    // agents never get their IsStreaming / AgentAnim.state synced.
    const prevIsEditingRef = useRef(isEditing);
    useEffect(() => {
        const wasEditing = prevIsEditingRef.current;
        prevIsEditingRef.current = isEditing;
        if (wasEditing && !isEditing) {
            // Force a new Map so streamingSet re-derives with a new reference,
            // triggering the ECS sync after the new entities are spawned.
            setStreamingMap(prev => new Map(prev));
        }
    }, [isEditing]);

    const layerHandle = useRef<AgentLayerHandle>({
        positionsRef: { current: new Float32Array(activeAgents.length) } as RefObject<Float32Array>,
        attackStateRef: { current: new Uint8Array(activeAgents.length) } as RefObject<Uint8Array>,
        facingRef: { current: new Uint8Array(activeAgents.length) } as RefObject<Uint8Array>,
        eidsRef: { current: new Uint32Array(activeAgents.length) } as RefObject<Uint32Array>,
    }).current;

    // Only real (non-dummy) agents need streaming watchers
    const realAgentIds = useMemo(
        () => activeAgents
            .filter(a => !a.id?.startsWith('dummy-') && a.id)
            .map(a => a.id!),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [activeAgents.map(a => a.id).join(',')],
    );

    // ── Bubble slot queue (max MAX_VISIBLE_BUBBLES visible at once) ─────────
    // Ordered oldest → newest. Only contains agentIdx values that currently
    // hold a bubble slot. FIFO eviction: when a new bubble needs a slot and
    // the queue is already full, the oldest holder is evicted directly via
    // its registered setter — no re-render of the other 149 agents.
    //
    // Hover protection: a bubble the user is currently hovering is never
    // evicted, no matter how long it's been sitting in the queue. Eviction
    // skips forward to the oldest *unhovered* entry instead. If every slot
    // in the queue happens to be hovered, the queue is allowed to briefly
    // exceed MAX_VISIBLE_BUBBLES rather than yank a bubble out from under
    // the cursor — reconcileBubbleQueue() trims it back down as soon as any
    // hover ends.
    const bubbleQueueRef = useRef<number[]>([]);
    const bubbleSettersRef = useRef<Map<number, (visible: boolean) => void>>(new Map());
    const hoveredSetRef = useRef<Set<number>>(new Set());

    const reconcileBubbleQueue = useCallback(() => {
        const queue = bubbleQueueRef.current;
        while (queue.length > MAX_VISIBLE_BUBBLES) {
            let evictPos = -1;
            for (let i = 0; i < queue.length; i++) {
                if (!hoveredSetRef.current.has(queue[i])) { evictPos = i; break; }
            }
            if (evictPos === -1) break; // everything left is hovered — leave it be
            const evicted = queue.splice(evictPos, 1)[0];
            bubbleSettersRef.current.get(evicted)?.(false);
        }
    }, []);

    const requestBubbleSlot = useCallback((agentIdx: number) => {
        const queue = bubbleQueueRef.current;
        const existingPos = queue.indexOf(agentIdx);
        if (existingPos !== -1) {
            // Already holds a slot — bump to "most recent" so it's not the next evicted.
            queue.splice(existingPos, 1);
            queue.push(agentIdx);
            return;
        }
        queue.push(agentIdx);
        reconcileBubbleQueue();
    }, [reconcileBubbleQueue]);

    const releaseBubbleSlot = useCallback((agentIdx: number) => {
        const queue = bubbleQueueRef.current;
        const pos = queue.indexOf(agentIdx);
        if (pos !== -1) queue.splice(pos, 1);
    }, []);

    const registerBubbleSetter = useCallback((agentIdx: number, setter: ((v: boolean) => void) | null) => {
        if (setter) bubbleSettersRef.current.set(agentIdx, setter);
        else bubbleSettersRef.current.delete(agentIdx);
    }, []);

    const setBubbleHovered = useCallback((agentIdx: number, hovered: boolean) => {
        if (hovered) {
            hoveredSetRef.current.add(agentIdx);
        } else {
            hoveredSetRef.current.delete(agentIdx);
            // A hover just ended — if the queue grew past the cap while this
            // (and maybe others) were protected, trim it now.
            reconcileBubbleQueue();
        }
    }, [reconcileBubbleQueue]);


    const [hide, setHide] = useState(false);

    const agentIdRef = useRef<string | null>(agentId);
    const chatIdRef = useRef<string | null>(chatId);
    chatIdRef.current = chatId;
    agentIdRef.current = agentId;

    useEffect(() => {
        if ((
            chatId !== null   ||
            agentId !== null  ||
            isCreateTask      ||
            showAgentsDialog  ||
            showTaskDialog)) {
            setHide(true)
        } else {
            setTimeout(() => setHide((
                chatIdRef.current !== null   ||
                agentIdRef.current !== null) ||
                isCreateTaskRef.current      ||
                showAgentsDialogRef.current  ||
                showTaskDialogRef.current
            ), 200)
        }
    }, [chatId, agentId, isCreateTask, showAgentsDialog, showTaskDialog])

    return (
        <div
            ref={containerRef}
            id="agent-floor"
            className={clsx(
                "fixed bottom-0 left-0 w-full h-full pointer-events-none z-50 overflow-visible",
                (hide || !showAgentViz) && "opacity-0",
            )}
        >
            {/* ── PixiJS canvas — transparent, pointer-events:none ───────── */}
            <div
                className={clsx(
                    'w-[700px] h-50 absolute cursor-pointer bottom-0 left-0',
                    isEditing && 'pointer-events-auto border hover:ring-2',
                )}
                style={{
                    transform: `translate(${position.x}px, ${position.y}px)`,
                    willChange: 'transform',
                }}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onDoubleClick={() => setPosition({ x: 0, y: 0 })}

                data-tauri-cursor-region={isEditing ? "true" : "false"}
            >
                <div className="absolute inset-0 pointer-events-none" style={{ overflow: 'visible' }}>
                    <Application
                        width={width}
                        height={300}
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
                            isEditing={isEditing}
                            posRef={layerHandle.positionsRef as RefObject<Float32Array>}
                            attackStateRef={layerHandle.attackStateRef as RefObject<Uint8Array>}
                            onNavigate={() => { if (agent.id && !agent.id.startsWith('dummy-')) window.dispatchEvent(new CustomEvent('openChat', { detail: { chatId: agent.id } })); }}
                            requestBubbleSlot={requestBubbleSlot}
                            releaseBubbleSlot={releaseBubbleSlot}
                            registerBubbleSetter={registerBubbleSetter}
                            setBubbleHovered={setBubbleHovered}
                        />
                    ))}
                </div>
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