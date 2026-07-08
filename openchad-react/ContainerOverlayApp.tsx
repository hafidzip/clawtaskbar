import { useCallback, useEffect, useRef, useState } from 'react'
import { selectModel } from './components/sidebar'
import React from 'react'
import { usePython, usePythonEvent } from './components/usePython'
import { useSettings } from './components/useSettings'
import { Dialog as DialogUI, DialogContent, DialogHeader, DialogTitle } from "./components/ui/dialog"
import {
    ContextMenu,
    ContextMenuContent,
    ContextMenuItem,
    ContextMenuSeparator,
    ContextMenuTrigger,
} from "./components/ui/context-menu"

const isTauri = typeof window !== "undefined" && !!(window as any).__TAURI__;

import { register, unregister, isRegistered } from "@tauri-apps/plugin-global-shortcut"
import { getCurrentWindow, cursorPosition, currentMonitor } from '@tauri-apps/api/window';
import { LogicalSize, LogicalPosition } from '@tauri-apps/api/dpi';

let shortcutPromiseChain = Promise.resolve();




import { hideSplashScreen } from "vite-plugin-splash-screen/runtime";
import LocalModel from './components/localmodel'
import Credentials from './components/credentials'
import CustomEndpoint from './components/customendpoint'
import McpServers from './components/mcp'
import { useGlobal } from './components/useGlobal'
import { Button } from './ui'
import { AlarmCheck, Check, Code, GitBranch, Globe, HardDrive, Key, Plus, Search, Settings, X } from 'lucide-react'
import clsx from 'clsx'
import { Dropdown } from './components/dropdown'
import { openUrl } from '@tauri-apps/plugin-opener'
import uuidv4 from './utils/uuid'
import Markdown from 'react-markdown'
import rehypeRaw from 'rehype-raw'
import remarkGfm from 'remark-gfm'
import Composer, { type ScheduleInterval } from './components/composer'
import { AnimatePresence, motion, type Variants } from 'motion/react'
import Tasks from './components/Tasks'
import { useDatabase, generateIdFromString, type IAgent } from './index'
import Chat from './components/chat'
import type { Model } from './utils'
import { useDatabaseImpl } from './components/useDatabase'
import { sha256 } from 'js-sha256'
import TaskBarAgent from './TaskBarAgent'
import TimerApp from './TimerApp'
import StopwatchApp from './StopwatchApp'
import { createTodoListApp, normalizeTodoListMarkdown } from './TodoListApp'


export type OverlayApps = {
    dialogLabel?: string,
    dialogEvent?: string,
    id: string;
    App: React.ComponentType<any>;
    pos: {
        x: number;
        y: number;
    }
    rotation: number;
    scale: number;
    html?: string;
    appname?: string;
    box?: { width: number; height: number; color: string; opacity: number };
    todo?: string;
    data?: any;
}

// ---------------------------------------------------------------------------
// Factory functions for creating custom HTML / MDX overlay source components
// ---------------------------------------------------------------------------
function parseStyleString(styleStr: string): React.CSSProperties {
    const styleObj: Record<string, string> = {};
    const rules = styleStr.split(';');
    rules.forEach((rule) => {
        const parts = rule.split(':');
        if (parts.length < 2) return;
        const key = parts[0].trim();
        let value = parts.slice(1).join(':').trim();

        // Strip wrapping quotes if present
        if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
            value = value.slice(1, -1).trim();
        }

        if (!key) return;
        // Convert CSS property name to camelCase (e.g., background-color -> backgroundColor)
        const camelCaseKey = key.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
        styleObj[camelCaseKey] = value;
    });
    return styleObj as React.CSSProperties;
}

function rehypeStyleToObject() {
    return (tree: any) => {
        const visit = (node: any) => {
            if (node.type === 'element' && node.properties) {
                if (typeof node.properties.style === 'string') {
                    node.properties.style = parseStyleString(node.properties.style);
                }
            }
            if (node.children) {
                node.children.forEach(visit);
            }
        };
        visit(tree);
    };
}

function createHtmlSourceApp(html: any): React.ComponentType {
    const safeHtml = typeof html === 'string' ? html : (html ? String(html) : '');
    const HtmlSourceApp = React.memo(() => (
        <div
            className="w-fit h-fit"
            dangerouslySetInnerHTML={{ __html: safeHtml }}
        />
    ));
    HtmlSourceApp.displayName = 'HtmlSourceApp';
    return HtmlSourceApp;
}

function createBoxApp(width: number, height: number, color: string, opacity: number): React.ComponentType {
    const BoxApp = React.memo(() => (
        <div
            style={{
                width,
                height,
                backgroundColor: color,
                opacity,
                borderRadius: 4,
            }}
        />
    ));
    BoxApp.displayName = 'BoxApp';
    return BoxApp;
}

// ============================================================================
// OverlayAppItem — memoized per-app wrapper with drag / rotate / scale
// All interactions mutate DOM refs directly (zero re-renders during gesture).
// Values are committed to state only on pointer-up.
// ============================================================================

interface OverlayAppItemProps {
    app: OverlayApps;
    isEditing: boolean;
    isSelected: boolean;
    onSelect: () => void;
    onUpdate: (id: string, patch: Partial<OverlayApps>) => void;
}

const handles = [
    { name: 'top-left', cursor: 'nwse-resize', style: { top: -4, left: -4 } },
    { name: 'top-center', cursor: 'ns-resize', style: { top: -4, left: 'calc(50% - 4px)' } },
    { name: 'top-right', cursor: 'nesw-resize', style: { top: -4, right: -4 } },
    { name: 'middle-left', cursor: 'ew-resize', style: { top: 'calc(50% - 4px)', left: -4 } },
    { name: 'middle-right', cursor: 'ew-resize', style: { top: 'calc(50% - 4px)', right: -4 } },
    { name: 'bottom-left', cursor: 'nesw-resize', style: { bottom: -4, left: -4 } },
    { name: 'bottom-center', cursor: 'ns-resize', style: { bottom: -4, left: 'calc(50% - 4px)' } },
    { name: 'bottom-right', cursor: 'nwse-resize', style: { bottom: -4, right: -4 } },
];


const OverlayAppItem = React.memo(function OverlayAppItem({
    app,
    isEditing,
    isSelected,
    onSelect,
    onUpdate,
}: OverlayAppItemProps) {
    const containerRef = useRef<HTMLDivElement>(null);
    const [isHovered, setIsHovered] = useState(false);

    // Live mutable transform values (never trigger re-renders)
    const live = useRef({ x: app.pos.x, y: app.pos.y, rotation: app.rotation, scale: app.scale });

    // Keep live ref in sync when committed state changes (e.g. from another source)
    useEffect(() => {
        live.current = { x: app.pos.x, y: app.pos.y, rotation: app.rotation, scale: app.scale };
        applyTransform();
    }, [app.pos.x, app.pos.y, app.rotation, app.scale]);

    const applyTransform = useCallback(() => {
        const el = containerRef.current;
        if (!el) return;
        const { x, y, rotation, scale } = live.current;
        el.style.left = `calc(50% + ${x}px)`;
        el.style.top = `calc(50% + ${y}px)`;
        el.style.transform = `translate(-50%, -50%) rotate(${rotation}deg) scale(${scale})`;
    }, []);

    // ---- Drag (default pointer) & Rotate (Alt+drag shortcut) ----
    const onPointerDown = useCallback((e: React.PointerEvent) => {
        if (!isEditing) return;
        if (e.button == 2) return;

        // Select this source on interaction
        onSelect();

        const startX = e.clientX;
        const startY = e.clientY;
        const origX = live.current.x;
        const origY = live.current.y;
        const origRotation = live.current.rotation;
        const isRotate = e.altKey;

        // For rotation: compute angle from center of element to pointer
        const rect = containerRef.current?.getBoundingClientRect();
        const cx = rect ? rect.left + rect.width / 2 : startX;
        const cy = rect ? rect.top + rect.height / 2 : startY;
        const startAngle = Math.atan2(startY - cy, startX - cx) * (180 / Math.PI);

        const onMove = (ev: PointerEvent) => {
            if (isRotate) {
                const angle = Math.atan2(ev.clientY - cy, ev.clientX - cx) * (180 / Math.PI);
                live.current.rotation = origRotation + (angle - startAngle);
            } else {
                let targetX = origX + (ev.clientX - startX);
                let targetY = origY + (ev.clientY - startY);
                if (ev.ctrlKey) {
                    const gridSize = 25;
                    targetX = Math.round(targetX / gridSize) * gridSize;
                    targetY = Math.round(targetY / gridSize) * gridSize;
                }
                live.current.x = targetX;
                live.current.y = targetY;
            }
            applyTransform();
        };

        const onUp = () => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            // Commit to state
            if (isRotate) {
                onUpdate(app.id, { rotation: live.current.rotation });
            } else {
                onUpdate(app.id, { pos: { x: live.current.x, y: live.current.y } });
            }
        };



        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
    }, [isEditing, app.id, onSelect, onUpdate, applyTransform]);

    // ---- Rotation via Top Circle Handle ----
    const onRotateHandlePointerDown = useCallback((e: React.PointerEvent) => {
        e.preventDefault();
        e.stopPropagation();


        const rect = containerRef.current?.getBoundingClientRect();
        if (!rect) return;
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;

        const startAngle = Math.atan2(e.clientY - cy, e.clientX - cx) * (180 / Math.PI);
        const origRotation = live.current.rotation;

        const onMove = (ev: PointerEvent) => {
            const angle = Math.atan2(ev.clientY - cy, ev.clientX - cx) * (180 / Math.PI);
            live.current.rotation = origRotation + (angle - startAngle);
            applyTransform();
        };

        const onUp = () => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            onUpdate(app.id, { rotation: live.current.rotation });
        };

        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
    }, [app.id, onUpdate, applyTransform]);

    // ---- Scale via Handles ----
    const onScaleHandlePointerDown = useCallback((e: React.PointerEvent, handleName: string) => {
        e.preventDefault();
        e.stopPropagation();

        const rect = containerRef.current?.getBoundingClientRect();
        if (!rect) return;
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;

        const startX = e.clientX;
        const startY = e.clientY;
        const origScale = live.current.scale;

        const startDist = Math.hypot(startX - cx, startY - cy);
        if (startDist === 0) return;

        const onMove = (ev: PointerEvent) => {
            const currentDist = Math.hypot(ev.clientX - cx, ev.clientY - cy);
            let newScale = origScale * (currentDist / startDist);
            newScale = Math.max(0.1, Math.min(10, newScale));
            live.current.scale = newScale;
            applyTransform();
        };

        const onUp = () => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            onUpdate(app.id, { scale: live.current.scale });
        };

        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
    }, [app.id, onUpdate, applyTransform]);

    // ---- Scale via Scroll Wheel (convenience secondary gesture) ----
    useEffect(() => {
        if (!isEditing) return;
        const el = containerRef.current;
        if (!el) return;

        const onWheel = (e: WheelEvent) => {
            e.preventDefault();
            e.stopPropagation();
            const delta = e.deltaY > 0 ? -0.05 : 0.05;
            live.current.scale = Math.max(0.1, Math.min(10, live.current.scale + delta));
            applyTransform();
            // Debounced commit
            clearTimeout((onWheel as any)._t);
            (onWheel as any)._t = window.setTimeout(() => {
                onUpdate(app.id, { scale: live.current.scale });
            }, 150);
        };

        el.addEventListener('wheel', onWheel, { passive: false });
        return () => el.removeEventListener('wheel', onWheel);
    }, [isEditing, app.id, onUpdate, applyTransform]);

    const AppComponent = app.App;

    const content = (
        <div
            ref={containerRef}
            onPointerDown={onPointerDown}
            onContextMenu={(e) => {
                onSelect();
            }}
            onMouseEnter={() => isEditing && setIsHovered(true)}
            onMouseLeave={() => setIsHovered(false)}

            style={{
                position: 'absolute',
                left: `calc(50% + ${app.pos.x}px)`,
                top: `calc(50% + ${app.pos.y}px)`,
                transform: `translate(-50%, -50%) rotate(${app.rotation}deg) scale(${app.scale})`,
                cursor: isEditing ? 'grab' : 'default',
                userSelect: isEditing ? 'none' : 'auto',
                pointerEvents: 'auto',
            }}
        >
            {/* Editing overlay — visible border + handles */}
            {isEditing && (
                <div
                    style={{
                        position: 'absolute',
                        inset: -2,
                        border: isSelected
                            ? '2px solid #FF3B30'
                            : isHovered
                                ? '1.5px dashed rgba(255, 59, 48, 0.8)'
                                : '1px dashed rgba(255, 255, 255, 0.3)',
                        pointerEvents: 'none',
                        zIndex: 10,
                        transition: 'border-color 0.15s, border-style 0.15s',
                    }}
                >
                    {isSelected && (
                        <>
                            {/* 8 Corner & Edge Handles */}
                            {handles.map(h => (
                                <div
                                    key={h.name}
                                    onPointerDown={(e) => onScaleHandlePointerDown(e, h.name)}
                                    style={{
                                        position: 'absolute',
                                        width: 8,
                                        height: 8,
                                        background: '#FF3B30',
                                        border: '1px solid #FFFFFF',
                                        cursor: h.cursor,
                                        pointerEvents: 'auto',
                                        zIndex: 11,
                                        ...h.style
                                    }}
                                />
                            ))}
                            {/* Rotation Handle */}
                            <div
                                style={{
                                    position: 'absolute',
                                    top: -20,
                                    left: '50%',
                                    transform: 'translateX(-50%)',
                                    width: 2,
                                    height: 16,
                                    background: '#FF3B30',
                                    pointerEvents: 'none',
                                }}
                            />
                            <div
                                onPointerDown={onRotateHandlePointerDown}
                                style={{
                                    position: 'absolute',
                                    top: -26,
                                    left: '50%',
                                    transform: 'translateX(-50%)',
                                    width: 10,
                                    height: 10,
                                    borderRadius: '50%',
                                    background: '#FF3B30',
                                    border: '1px solid #FFFFFF',
                                    cursor: 'grab',
                                    pointerEvents: 'auto',
                                    zIndex: 12,
                                }}
                                title="Drag to rotate"
                            />
                        </>
                    )}
                </div>
            )}
            {/* Disable pointer events on the inner app when editing so drag works */}
            <div style={{ pointerEvents: isEditing ? 'none' : 'auto' }}>
                <AppComponent 
                    id={app.id} 
                    data={app.data} 
                    onUpdateData={(data: any) => {
                        const patch: Partial<OverlayApps> = { data };
                        if (app.todo !== undefined) {
                            patch.todo = data;
                        }
                        if (app.html !== undefined) {
                            patch.html = data;
                        }
                        onUpdate(app.id, patch);
                    }} 
                />
            </div>
        </div>
    );
    return content;
}, (prev, next) => {
    // Custom comparator: only re-render when this item's data actually changed
    return (
        prev.app.id === next.app.id &&
        prev.app.pos.x === next.app.pos.x &&
        prev.app.pos.y === next.app.pos.y &&
        prev.app.rotation === next.app.rotation &&
        prev.app.scale === next.app.scale &&
        prev.app.App === next.app.App &&
        prev.app.data === next.app.data &&
        prev.isEditing === next.isEditing &&
        prev.isSelected === next.isSelected &&
        prev.onSelect === next.onSelect &&
        prev.onUpdate === next.onUpdate
    );
});

export type AppRegistry = {
    name: string;
    dialogLabel?: string;
    dialogEvent?: string;
    App: React.ComponentType,
    Icon: React.JSX.Element,
}

const composerVariants: Variants = {
    initial: { opacity: 0, y: -20, scale: 0.95 },
    animate: { opacity: 1, y: 0, scale: 1 },
    exit: (custom: boolean) => custom
        ? { opacity: [1, 1, 0], y: 500, x: 750, scale: 0.85, transition: { duration: 0.3, ease: 'easeOut' } }
        : { opacity: 0, transition: { duration: 0 } }
};

export type Task = {
    id: string,
    query: string,
    title: string | null
}

export default function ContainerOverlayApp(
    {
        Repository,
        CustomMenu,
        AppRegistry: externalRegistry = []
    }
        :
        {
            Repository?: string,
            AppRegistry?: AppRegistry[],
            CustomMenu?: React.JSX.Element
        }) {

    // Built-in apps merged with any externally registered apps
    const AppRegistry: AppRegistry[] = [
        {
            name: 'Timer',
            App: TimerApp,
            Icon: (
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="10" />
                    <polyline points="12 6 12 12 16 14" />
                </svg>
            ),
        },
        {
            name: 'Stopwatch',
            App: StopwatchApp,
            Icon: (
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="13" r="8" />
                    <polyline points="12 9 12 13 14 15" />
                    <line x1="9" y1="2" x2="15" y2="2" />
                    <line x1="12" y1="2" x2="12" y2="5" />
                </svg>
            ),
        },
        ...externalRegistry,
    ];

    const { pyInvoke } = usePython();
    const { settings, updateSetting } = useSettings();
    const [mounted, setMounted] = useState(false);
    const [searchQuery, setSearchQuery] = useState('');

    const [chatId, setChatId] = useGlobal<string | null>('chatId', { initialValue: null })
    const [dialog, setDialog] = useGlobal<string>("overlay-app-dialog", { initialValue: '' })
    const [model, setModel] = useDatabaseImpl<Model>("model", { initialValue: { name: null, id: null } });
    const [openWithY, setOpenWithY] = useState(false)
    const [showTaskDialog, setShowTaskDialog] = useGlobal('showTaskDialog', { initialValue: false })
    const [showMcpDialog, setShowMcpDialog] = useGlobal('showMcpDialog', { initialValue: false })
    const [showCredentialsDialog, setShowCredentialsDialog] = useGlobal('showCredentialsDialog', { initialValue: false })
    const [showLocalModelDialog, setShowLocalModelDialog] = useGlobal('showLocalModelDialog', { initialValue: false })
    const [showCustomEndpointDialog, setShowCustomEndpointDialog] = useGlobal('showCustomEndpointDialog', { initialValue: false })
    const [setupModel, setSetupModel] = useState(false);
    const [appsState, setAppsState] = useGlobal<OverlayApps[]>("overlay-apps", { initialValue: [] });
    const [isLoaded, setIsLoaded] = useState(false);
    const composerRef = useRef<HTMLTextAreaElement>(null);

    useEffect(() => {
        (window as any).checkricek = JSON.stringify(appsState)
    }, [appsState])

    useEffect(() => {

        if (!isTauri) {
            setIsLoaded(true);

            return;
        }
        (async () => {
            try {
                // 1. Create table (removed trailing comma)
                await pyInvoke("sqlite", {
                    db: "global",
                    table: "apps",
                    command: "execute",
                    sql: `CREATE TABLE IF NOT EXISTS apps (
              id      TEXT PRIMARY KEY,
              data   TEXT
            )`,
                    params: []
                });

                // 2. Query after table is guaranteed to exist
                const savedApps = (await pyInvoke("sqlite", {
                    db: "global",
                    table: "apps",
                    command: "query",
                    sql: "SELECT * FROM apps"
                })).data as any[];

                console.warn("Initial Saved Apps:", savedApps);

                // Helper to serialize defaults (excluding ComponentType `App`)
                const serializeDefaults = (appsList: OverlayApps[]) => {
                    return JSON.stringify(appsList.map(({ App, ...rest }) => rest));
                };

                const defaultsRow = savedApps.find(row => row.id === 'defaults');
                const activeRow = savedApps.find(row => row.id === '1');
                if (activeRow) {
                    // Parse saved apps state and restore the component mappings
                    const parsed = JSON.parse(activeRow.data) as any[];
                    const loadedApps = parsed.map((item: any) => {
                        if (item.appname) {
                            const registryApp = AppRegistry.find(r => r.name === item.appname);
                            if (registryApp) {
                                return {
                                    ...item,
                                    App: registryApp.App
                                };
                            }
                        }
                        if (item.html) {
                            return {
                                ...item,
                                App: createHtmlSourceApp(item.html)
                            };
                        }
                        if (item.box) {
                            return {
                                ...item,
                                App: createBoxApp(item.box.width, item.box.height, item.box.color, item.box.opacity)
                            };
                        }
                        if (item.todo) {
                            return {
                                ...item,
                                App: createTodoListApp(item.todo)
                            };
                        }
                        return null;
                    }).filter(Boolean) as OverlayApps[];

                    setAppsState(loadedApps);
                }
            } catch (err) {
                console.error("Error loading apps from SQLite:", err);
            }
            setIsLoaded(true);
        })();
    }, []);

    // 4. Save updates back to SQLite (debounced to avoid spamming the DB during drags)
    useEffect(() => {
        if (!isTauri || !isLoaded) return;

        const timer = setTimeout(async () => {
            try {
                await pyInvoke("sqlite", {
                    db: "global",
                    table: "apps",
                    command: "execute",
                    sql: `INSERT OR REPLACE INTO apps (id, data) VALUES (?, ?)`,
                    params: ['1', JSON.stringify(appsState)]
                });
            } catch (err) {
                console.error("Error saving appsState to database:", err);
            }
        }, 500);

        return () => clearTimeout(timer);
    }, [appsState, isLoaded]);

    const [isEditing, setIsEditing] = useGlobal('overlay-editing', { initialValue: false });
    const [isCreateTask, setIsCreateTask] = useGlobal('overlay-create-task', { initialValue: false });
    const [selectedAppId, setSelectedAppId] = useGlobal('overlay-selected-app-id', { initialValue: '' });
    const [animateExit, setAnimateExit] = useState(true);
    const [selectedAgent, setSelectedAgent] = useDatabaseImpl<IAgent>("selected-agent", { initialValue: { name: null, id: null } });
    const [taskInterval, setTaskInterval] = useDatabaseImpl<ScheduleInterval>("taskInterval", { initialValue: 'once' });

    // State for the "Add Source" dialog (HTML / MDX / To-Do code editor)
    const [addSourceType, setAddSourceType] = useState<'html' | 'mdx' | 'todo' | null>(null);
    const [addSourceContent, setAddSourceContent] = useState('');
    const [editingAppId, setEditingAppId] = useState<string | null>(null);

    // State for the "Add Box" dialog
    const [addBoxOpen, setAddBoxOpen] = useState(false);
    const [editingBoxId, setEditingBoxId] = useState<string | null>(null);
    const [boxWidth, setBoxWidth] = useState('200');
    const [boxHeight, setBoxHeight] = useState('200');
    const [boxColor, setBoxColor] = useState('#3b82f6');
    const [boxOpacity, setBoxOpacity] = useState('1');



    // Ref to keep handleMenuAction stable and avoid re-renders
    const appsStateRef = useRef(appsState);
    useEffect(() => {
        appsStateRef.current = appsState;
    }, [appsState]);

    // Undo/Redo history tracking state & refs
    const pastRef = useRef<OverlayApps[][]>([]);
    const futureRef = useRef<OverlayApps[][]>([]);
    const lastStateRef = useRef<OverlayApps[]>(appsState);
    const isUndoRedoingRef = useRef(false);
    const [, setCanUndo] = useState(false);
    const [, setCanRedo] = useState(false);

    const undo = useCallback(() => {
        if (pastRef.current.length === 0) return;
        const previous = pastRef.current.pop();
        if (!previous) return;

        futureRef.current.push(appsStateRef.current);
        isUndoRedoingRef.current = true;
        setAppsState(previous);
        setCanUndo(pastRef.current.length > 0);
        setCanRedo(true);
    }, [setAppsState]);

    const redo = useCallback(() => {
        if (futureRef.current.length === 0) return;
        const next = futureRef.current.pop();
        if (!next) return;

        pastRef.current.push(appsStateRef.current);
        isUndoRedoingRef.current = true;
        setAppsState(next);
        setCanUndo(true);
        setCanRedo(futureRef.current.length > 0);
    }, [setAppsState]);

    const duplicateApp = useCallback((id: string) => {
        const originalApp = appsStateRef.current.find((a : OverlayApps) => a.id === id);
        if (!originalApp) return;

        const newId = uuidv4();
        const duplicatedApp = {
            ...originalApp,
            id: newId,
            pos: {
                x: originalApp.pos.x + 20,
                y: originalApp.pos.y + 20
            }
        };

        setAppsState((prev: OverlayApps[]) => [...prev, duplicatedApp]);
        setSelectedAppId(newId);
    }, [setAppsState, setSelectedAppId]);

    useEffect(() => {
        if (!isEditing) {
            pastRef.current = [];
            futureRef.current = [];
            lastStateRef.current = appsState;
            setCanUndo(false);
            setCanRedo(false);
            return;
        }

        if (isUndoRedoingRef.current) {
            isUndoRedoingRef.current = false;
            lastStateRef.current = appsState;
            setCanUndo(pastRef.current.length > 0);
            setCanRedo(futureRef.current.length > 0);
            return;
        }

        if (JSON.stringify(lastStateRef.current) !== JSON.stringify(appsState)) {
            pastRef.current.push(lastStateRef.current);
            futureRef.current = [];
            lastStateRef.current = appsState;
            setCanUndo(true);
            setCanRedo(false);
        }
    }, [appsState, isEditing]);

    const closeDialog = () => {
        setAddSourceType(null);
        setAddSourceContent('');
        setEditingAppId(null);
    };

    useEffect(() => {
        if (!isTauri) return;

        const win = getCurrentWindow();
        let winPos = { x: 0, y: 0 };
        let scale = 1;
        let active = true;

        // Initialize cache
        win.innerPosition().then(pos => {
            if (active) winPos = pos;
        }).catch(err => console.error("Error getting window position:", err));

        win.scaleFactor().then(s => {
            if (active) scale = s;
        }).catch(err => console.error("Error getting window scale factor:", err));

        // Store listeners to clean up
        const cleanups: (() => void)[] = [];

        win.onMoved(({ payload: pos }) => {
            if (active) winPos = pos;
        }).then(unlisten => {
            if (active) cleanups.push(unlisten);
            else unlisten();
        }).catch(err => console.error("Error listening onMoved:", err));

        win.onResized(async () => {
            try {
                const pos = await win.innerPosition();
                if (active) winPos = pos;
            } catch (err) {
                console.error("Error updating window position on resize:", err);
            }
        }).then(unlisten => {
            if (active) cleanups.push(unlisten);
            else unlisten();
        }).catch(err => console.error("Error listening onResized:", err));

        win.onScaleChanged(({ payload }) => {
            if (active) scale = payload.scaleFactor;
        }).then(unlisten => {
            if (active) cleanups.push(unlisten);
            else unlisten();
        }).catch(err => console.error("Error listening onScaleChanged:", err));

        // Let's set up the loop
        let intervalId: any = null;
        let lastIgnore: boolean | null = null;

        if (isEditing || isCreateTask) {
            lastIgnore = false;
            win.setIgnoreCursorEvents(false).catch(err => console.error(err));
            win.setFocusable(true).catch(err => console.error(err));
            win.setFocus().catch(err => console.error(err));
        } else {
            win.setFocusable(false).catch(err => console.error(err));
            intervalId = setInterval(async () => {
                try {
                    const isInputFocused = !!(
                        document.hasFocus() &&
                        document.activeElement && (
                            document.activeElement.tagName === 'INPUT' ||
                            document.activeElement.tagName === 'TEXTAREA' ||
                            document.activeElement.getAttribute('contenteditable') === 'true'
                        )
                    );

                    const cursor = await cursorPosition();
                    const localX = (cursor.x - winPos.x) / scale;
                    const localY = (cursor.y - winPos.y) / scale;

                    const elements = document.querySelectorAll('[data-tauri-cursor-region=true]');

                    let overRegion = isInputFocused;
                    if (!overRegion) {
                        for (let i = 0; i < elements.length; i++) {
                            const el = elements[i];
                            const rect = el.getBoundingClientRect();
                            if (
                                localX >= rect.left &&
                                localX <= rect.right &&
                                localY >= rect.top &&
                                localY <= rect.bottom
                            ) {
                                overRegion = true;
                                break;
                            }
                        }
                    }

                    const nextIgnore = !overRegion;
                    if (active && lastIgnore !== nextIgnore) {
                        lastIgnore = nextIgnore;
                        await win.setIgnoreCursorEvents(nextIgnore);
                        await win.setFocusable(!nextIgnore);
                        if (!nextIgnore) {
                            // Cursor just entered an interactive region — steal focus so
                            // clicks land on the overlay instead of the app beneath.
                            await win.setFocus();
                        }
                    }
                } catch (err) {
                    console.error("Error in hit-testing loop:", err);
                }
            }, 50);
        }

        return () => {
            active = false;
            if (intervalId) clearInterval(intervalId);
            cleanups.forEach(unlisten => unlisten());
        };
    }, [isEditing, isCreateTask]);

    // Stable callback: update a single app's transform without replacing the whole array reference for siblings
    const handleAppUpdate = useCallback((id: string, patch: Partial<OverlayApps>) => {
        setAppsState((prev: OverlayApps[]) =>
            prev.map(a => a.id === id ? { ...a, ...patch } : a)
        );
    }, [setAppsState]);

    const handleMenuAction = useCallback((id: string, action: string) => {
        switch (action) {
            case 'edit': {
                const item = appsStateRef.current.find((a : OverlayApps) => a.id === id);
                if (!item) break;
                if (item.html) {
                    setAddSourceContent(item.html);
                    setAddSourceType('html');
                    setEditingAppId(id);
                }
                if (item.box) {
                    setBoxWidth(String(item.box.width));
                    setBoxHeight(String(item.box.height));
                    setBoxColor(item.box.color);
                    setBoxOpacity(String(item.box.opacity));
                    setEditingBoxId(id);
                    setAddBoxOpen(true);
                }
                if (item.todo) {
                    setAddSourceContent(typeof item.todo === 'string' ? item.todo : '');
                    setAddSourceType('todo');
                    setEditingAppId(id);
                }
                break;
            }
            case 'bring-to-front':
                setAppsState((prev: OverlayApps[]) => {
                    const item = prev.find(a => a.id === id);
                    if (!item) return prev;
                    return [...prev.filter(a => a.id !== id), item];
                });
                break;
            case 'send-to-back':
                setAppsState((prev: OverlayApps[]) => {
                    const item = prev.find(a => a.id === id);
                    if (!item) return prev;
                    return [item, ...prev.filter(a => a.id !== id)];
                });
                break;
            case 'center':
                handleAppUpdate(id, { pos: { x: 0, y: 0 } });
                break;
            case 'reset-scale':
                handleAppUpdate(id, { scale: 1 });
                break;
            case 'reset-rotation':
                handleAppUpdate(id, { rotation: 0 });
                break;
            case 'reset-transform':
                handleAppUpdate(id, { pos: { x: 0, y: 0 }, scale: 1, rotation: 0 });
                break;
            case 'delete':
                setAppsState((prev: OverlayApps[]) => prev.filter(a => a.id !== id));
                if (selectedAppId === id) {
                    setSelectedAppId('');
                }
                break;
            default:
                if (action.startsWith('trigger-dialog:')) {
                    const dialogName = action.replace('trigger-dialog:', '');
                    setSelectedAppId('');
                    setDialog(dialogName);
                }
                break;
        }
    }, [setAppsState, handleAppUpdate, selectedAppId, setSelectedAppId]);

    const handleContainerPointerDown = useCallback((e: React.PointerEvent) => {
        if (!isEditing) return;
        // If clicking the empty container itself, clear the active selection
        if (e.target === e.currentTarget) {
            setSelectedAppId('');
        }
    }, [isEditing, setSelectedAppId]);

    const addLocalModel = useCallback(async (paths: string[]): Promise<void> => {
        let modelsArr: string[] = Array.isArray(settings["openchad/LocalModelProvider/local.model"]) ? settings["openchad/LocalModelProvider/local.model"] : [];
        await updateSetting("openchad/LocalModelProvider/local.model", [...new Set([...modelsArr, ...paths])])
    }, [settings]);
    const deleteLocalModel = useCallback(async (path: string): Promise<void> => {
        let modelsArr: string[] = Array.isArray(settings["openchad/LocalModelProvider/local.model"]) ? settings["openchad/LocalModelProvider/local.model"] : [];
        await updateSetting("openchad/LocalModelProvider/local.model", modelsArr.filter((model) => model !== path))
    }, [settings]);
    const addEndpoint = useCallback(async (endpoint: string): Promise<void> => {
        let modelsArr: string[] = Array.isArray(settings["openchad/ProxyModelProvider/custom.endpoints"]) ? settings["openchad/ProxyModelProvider/custom.endpoints"] : [];
        await updateSetting("openchad/ProxyModelProvider/custom.endpoints", [...new Set([...modelsArr, endpoint])])
    }, [settings]);
    const deleteEndpoint = useCallback(async (endpoint: string): Promise<void> => {
        let modelsArr: string[] = Array.isArray(settings["openchad/ProxyModelProvider/custom.endpoints"]) ? settings["openchad/ProxyModelProvider/custom.endpoints"] : [];
        await updateSetting("openchad/ProxyModelProvider/custom.endpoints", modelsArr.filter((model) => model !== endpoint))
    }, [settings]);

    const [mcpStatuses, setMcpStatuses] = useState<Record<string, "connected" | "disconnected" | "disconnecting" | "connecting" | "error">>({});
    usePythonEvent('mcp_statuses', (data: any) => {
        setMcpStatuses(data);
    })
    useEffect(() => {
        (async () => {
            const res = await pyInvoke("mcp_tool/statuses")
            if (res.statuses) {
                setMcpStatuses(res.statuses)
            }
        })()
    }, [])

    useEffect(() => {
        if (!mounted) return;

        const handleKeyDown = (e: KeyboardEvent) => {
            // Check if user is typing in an input/textarea/editable element
            const active = document.activeElement;
            const isInputActive = active && (
                active.tagName.toLowerCase() === 'input' ||
                active.tagName.toLowerCase() === 'textarea' ||
                active.getAttribute('contenteditable') === 'true'
            );
            if (isInputActive) return;

            // Block edit shortcuts when a custom dialog is active
            if (dialog !== '') return;

            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "p") {
                e.preventDefault();
                e.stopImmediatePropagation();
            }

            if (isEditing && selectedAppId !== '' && (e.key.toLowerCase() === "delete" || e.key.toLowerCase() === "backspace")) {
                handleMenuAction(selectedAppId, "delete");
            }

            if (isEditing && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
                e.preventDefault();
                if (selectedAppId !== '') {
                    duplicateApp(selectedAppId);
                }
            }

            if (isEditing) {
                const isUndo = (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey;
                const isRedo =
                    ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') ||
                    ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && e.shiftKey);

                if (isUndo) {
                    e.preventDefault();
                    undo();
                } else if (isRedo) {
                    e.preventDefault();
                    redo();
                }
            }
        };

        const handleClick = (e: MouseEvent) => {
            const anchor = (e.target as Element).closest("a");
            if (!anchor) return;

            const href = anchor.getAttribute("href");
            if (href?.startsWith("http") || href?.startsWith("//")) {
                e.preventDefault();
                openUrl(href); // open in system browser
            }
        }

        window.addEventListener('keydown', handleKeyDown);
        return () => {
            window.removeEventListener('keydown', handleKeyDown);
        }
    }, [mounted, isEditing, selectedAppId, handleMenuAction, undo, redo, duplicateApp, dialog]);


    useEffect(() => {
        const handler = (e: MouseEvent) => {
            e.preventDefault()
            e.stopPropagation()
        };
        window.addEventListener("click", handler);
        return () => window.removeEventListener("click", handler);
    }, []);

    const checkModel = async () => {
        const res: any = await pyInvoke<{ data?: Record<string, unknown> }>('file', {
            command: "read",
            filename: "config.json",
            base_dir: "python",
        });
        const config = res?.data?.content as string | undefined;
        if (!config) {
            setSetupModel(true);
            return;
        }
        const parsed = JSON.parse(config);
        if (!parsed.available_models) {
            setSetupModel(true);
            return;
        }
        if (Object.keys(parsed.available_models).length === 0) {
            setSetupModel(true);
            return;
        }
        setSetupModel(false);
    }
    useEffect(() => {
        (async () => await checkModel())()
        hideSplashScreen();
    },
        [])
    useEffect(() => {
        let __timeout: any;
        if (setupModel && (!showCredentialsDialog && !showCustomEndpointDialog && !showLocalModelDialog)) {
            __timeout = setTimeout(() => checkModel(), 100);
        }
        return () => {
            clearTimeout(__timeout);
        }
    },
        [setupModel, showCredentialsDialog, showCustomEndpointDialog, showLocalModelDialog])

    useEffect(() => {
        (async () => {
            const res = await fetch("/api/get_plugin_dirs");
            const data = await res.json();
            (window as any).PROJECT_ROOT = data.PROJECT_ROOT;
            (window as any).PYTHON_ROOT = data.PYTHON_ROOT;
            (window as any).BACKENDS_DIR = data.BACKENDS_DIR;
            (window as any).PIPELINES_DIR = data.PIPELINES_DIR;
            (window as any).TOOLS_DIR = data.TOOLS_DIR;
            (window as any).MODEL_PROVIDERS_DIR = data.MODEL_PROVIDERS_DIR;
            (window as any).SETTINGS_DIR = data.SETTINGS_DIR;
            // Attach to the window or a specific element
        })();
    }, []);


    useEffect(() => {
        setMounted(true);
        if (isTauri) {
            const win = getCurrentWindow();
            currentMonitor().then((monitor) => {
                if (monitor) {
                    const { width, height } = monitor.size;
                    console.warn("width", width, "height", height);
                    // First set size and position
                    win.setSize(new LogicalSize(width, height))
                        .then(() => win.setPosition(new LogicalPosition(0, 0)))
                        .then(() => {
                            // Toggle decorations to force Windows to redraw without the frame
                            return win.setDecorations(true);
                        })
                        .then(() => win.setDecorations(false))
                        .catch(err => console.error("Error setting window size/decorations:", err));
                }
            }).catch(err => console.error("Error getting monitor:", err));
        }
    }, []);

    useEffect(() => {
        if (!isTauri) return;
        if (mounted) {
            shortcutPromiseChain = shortcutPromiseChain.then(async () => {
                try {
                    if (!(await isRegistered("CmdOrCtrl+Shift+E"))) {
                        await register("CmdOrCtrl+Shift+E", async () => {
                            setIsEditing(!isEditing);
                            setOpenWithY(false);
                            setDialog('')
                            setIsCreateTask(false);
                        })
                    }

                    if (!(await isRegistered("CmdOrCtrl+Shift+T"))) {
                        await register("CmdOrCtrl+Shift+T", async () => {

                            setAnimateExit(true);
                            setIsCreateTask(true);
                            setOpenWithY(false);
                            setIsEditing(false);
                            setDialog('')
                            setShowTaskDialog(false);
                            setShowMcpDialog(false);
                            setShowCredentialsDialog(false);
                            setShowCustomEndpointDialog(false);
                            setShowLocalModelDialog(false);
                        })
                    }
                    if (!(await isRegistered("CmdOrCtrl+Shift+Y"))) {
                        await register("CmdOrCtrl+Shift+Y", async () => {
                            setOpenWithY(true);
                            setIsEditing(true);
                            setDialog('')
                            setShowTaskDialog(true);
                            setIsCreateTask(false);
                            setShowMcpDialog(false);
                            setShowCredentialsDialog(false);
                            setShowCustomEndpointDialog(false);
                            setShowLocalModelDialog(false);
                        })
                    }
                } catch (err) {
                    console.error("Error registering CmdOrCtrl+Shift+E:", err);
                }
                try {
                    if (!(await isRegistered("esc"))) {
                        await register("esc", async () => {
                            setOpenWithY(false);
                            setAnimateExit(false);
                            setDialog('')
                            setIsEditing(false);
                            setShowTaskDialog(false);
                            setIsCreateTask(false);
                            setShowMcpDialog(false);
                            setShowCredentialsDialog(false);
                            setShowCustomEndpointDialog(false);
                            setShowLocalModelDialog(false);
                        })
                    }
                } catch (err) {
                    console.error("Error registering esc:", err);
                }
            });
        }
        return () => {
            if (!isTauri) return;
            shortcutPromiseChain = shortcutPromiseChain.then(async () => {
                try {
                    if (await isRegistered("CmdOrCtrl+Shift+E")) {
                        await unregister("CmdOrCtrl+Shift+E");
                    }
                    if (await isRegistered("CmdOrCtrl+Shift+T")) {
                        await unregister("CmdOrCtrl+Shift+T");
                    }
                    if (await isRegistered("CmdOrCtrl+Shift+Y")) {
                        await unregister("CmdOrCtrl+Shift+Y");
                    }
                } catch (err) {
                    console.error("Error unregistering CmdOrCtrl+Shift+E:", err);
                }
                try {
                    if (await isRegistered("esc")) {
                        await unregister("esc");
                    }
                } catch (err) {
                    console.error("Error unregistering esc:", err);
                }
            });
        }
    }, [mounted])



    useEffect(() => {
        if (mounted) {
            document.documentElement.className = "dark"
        }
    }, [mounted])

    useEffect(() => {
        if (openWithY && !showTaskDialog && chatId === null) {
            setIsEditing(false);
            setOpenWithY(false);
        }
    }, [openWithY, showTaskDialog, chatId])

    const selectedApp = appsState.find((app: OverlayApps) => app.id === selectedAppId);



    return (
        <div>
            <style>{`
                html, body {
                    background: transparent !important;
                }
            `}</style>
            <div
                className={clsx(
                    'fixed w-[100vw] h-[100vh] top-0 left-0 z-50',
                    (!isEditing && !isCreateTask) ? "bg-transparent" : "bg-black/50"
                )}
                onPointerDown={handleContainerPointerDown}
            >
                {isLoaded && <>
                    <AnimatePresence custom={animateExit}>
                        {isCreateTask && (
                            <motion.div
                                key="composer-overlay"
                                custom={animateExit}
                                variants={composerVariants}
                                initial="initial"
                                animate="animate"
                                exit="exit"
                                transition={{ duration: 0.2, ease: 'easeOut' }}
                                className='w-full h-full absolute'
                                style={{ zIndex: 99999999999999 }}
                            >
                                <div className='w-full h-full flex items-center justify-center'>
                                    <div onClick={() => {
                                        setIsCreateTask(false);
                                        setAnimateExit(false);
                                    }} className='w-full h-full absolute top-0 left-0 bg-transparent'>

                                    </div>
                                    <Composer
                                        name={'task'}
                                        tabId={'task'}
                                        activeId={isCreateTask ? 'task' : 'task-inactive'}
                                        showModelSelection={true}
                                        showInterval={true}
                                        showHeader={false}
                                        workspace={'global'}
                                        agent={selectedAgent}
                                        setAgent={setSelectedAgent}
                                        selectionMode={'agent'}
                                        interval={taskInterval}
                                        onIntervalChange={setTaskInterval}
                                        onSubmit={async (value: string) => {
                                            console.log(value);
                                            setAnimateExit(true);
                                            setIsCreateTask(false);
                                            const taskId = uuidv4()
                                            const db = 'global';
                                            const sql = `INSERT OR REPLACE INTO tasks (id, metadata) VALUES (?, ?)`;
                                            await pyInvoke("sqlite", {
                                                db,
                                                command: "execute",
                                                sql: `CREATE TABLE IF NOT EXISTS tasks (
                                                                                id    TEXT PRIMARY KEY,
                                                                                metadata TEXT
                                                                            )`,
                                                params: []
                                            });

                                            await pyInvoke("sqlite", {
                                                db,
                                                command: "execute",
                                                sql,
                                                params: [
                                                    taskId,
                                                    JSON.stringify({
                                                        icon: 'AlarmClockCheck',
                                                        query: value,
                                                        interval: taskInterval,
                                                        agent: selectedAgent?.id,
                                                        timestamp: Date.now(),
                                                    })
                                                ]
                                            });
                                            if (taskInterval !== 'disabled' && taskInterval !== 'once') {
                                                const branch = sha256("0").slice(0, 32);
                                                const tbRaw = "msg_" + branch + "_0";
                                                // Note: do NOT pre-hash tbRaw — the backend hashes it as
                                                // generateIdFromString(tab_id + "/" + tb), matching MessageContainer's useDatabase.
                                                const branchId = sha256(branch).slice(0, 32);
                                                const branchIndex = 0;
                                                const activeId = taskId + "_response_" + branchId + "_0_" + branchIndex;

                                                const initTb = generateIdFromString(taskId + "/" + "message_state");

                                                let initialValue = {
                                                    title: { _v: taskId },
                                                    activeId: { _v: activeId },
                                                    errorMsg: { _v: "" },
                                                    initialized: { _v: true },
                                                    isStreaming: { _v: true },
                                                    context: { _v: "" },
                                                    dontStop: { _v: true },
                                                    isRead: { _v: false },
                                                }

                                                await pyInvoke("sqlite", {
                                                    db, table: initTb, command: 'sync_table', data: initialValue
                                                });

                                                let errorlog: string | null = null;
                                                if (selectedAgent?.id && value.trim().length > 0) {
                                                    try {
                                                        const streamRes = await pyInvoke("v1/chat/completions", {
                                                            id: activeId,
                                                            query: value,
                                                            stream: true,
                                                            agent: selectedAgent?.id,
                                                            tab_id: taskId,
                                                            branch_id: branchId,
                                                            index: branchIndex,
                                                            response_branch: 0,
                                                            tb: tbRaw,
                                                            workspace: db,
                                                            app_name: "",
                                                            pipeline: settings["Others/app_settings/string.pipeline"]?.value || "openchad/chat"
                                                        });
                                                        if (streamRes && typeof streamRes === 'object' && Symbol.asyncIterator in streamRes) {
                                                            for await (const _ of streamRes as any) { /* consume stream */ }
                                                        }
                                                    } catch (error) {
                                                        errorlog = JSON.stringify(error);
                                                    } finally {
                                                        await pyInvoke("sqlite", {
                                                            db, table: initTb, command: 'sync_table', data: {
                                                                ...initialValue,
                                                                ...(errorlog && { errorMsg: errorlog }),
                                                                isStreaming: { _v: false },
                                                                activeId: { _v: "" }
                                                            }
                                                        });
                                                    }
                                                } else {
                                                    await pyInvoke("sqlite", {
                                                        db, table: initTb, command: 'sync_table', data: {
                                                            ...initialValue,
                                                            errorMsg: { _v: "No Agent Selected" },
                                                            isStreaming: { _v: false },
                                                            activeId: { _v: "" }
                                                        }
                                                    });
                                                }
                                            }
                                        }}
                                        width={1920}
                                        height={1080}
                                        isStreaming={false}
                                        style={{ maxWidth: `100vw` }}
                                        ref={composerRef}
                                        maxHeight={'90vh'}
                                        className={clsx(
                                            "w-[768px] mx-auto z-30",
                                            'relative',
                                        )}
                                    />
                                </div>
                            </motion.div>
                        )}
                    </AnimatePresence>
                    <AnimatePresence>
                        {(isEditing) && typeof chatId === "string" && <div className='absolute top-0 left-0 bg-black/25 w-full h-full' style={{ zIndex: 99999999999999 }}>
                            <div className='w-full h-full flex items-center justify-center'>
                                <div onClick={() => { setChatId(null) }} className='absolute w-full h-full bg-transparent' />
                                <div className='w-[90vw] h-[90vh] bg-card border border-[hsl(var(--chat-border))] absolute overflow-hidden'>
                                    <div onClick={() => { setChatId(null) }} className="absolute right-5 top-5 cursor-pointer z-10">
                                        <X />
                                    </div>
                                    <Chat
                                        id={chatId}
                                        open={true}
                                    />
                                </div>
                            </div>
                        </div>}
                    </AnimatePresence>
                    <ContextMenu key={isEditing ? "editing" : "default"}>
                        <ContextMenuTrigger disabled={!isEditing}>
                            <div style={{ position: 'absolute', inset: 0 }}>
                                {appsState.map((app: OverlayApps) => (
                                    <OverlayAppItem
                                        key={app.id}
                                        app={app}
                                        isEditing={isEditing && dialog === ''}
                                        isSelected={app.id === selectedAppId && (
                                            !showCredentialsDialog &&
                                            !showTaskDialog &&
                                            !showCustomEndpointDialog &&
                                            !showLocalModelDialog &&
                                            !showCredentialsDialog &&
                                            chatId === null
                                        )}
                                        onSelect={() => {
                                            if (dialog == '') setSelectedAppId(app.id)
                                        }}
                                        onUpdate={handleAppUpdate}
                                    />
                                ))}
                            </div>
                        </ContextMenuTrigger>

                        <ContextMenuContent className="w-48 bg-zinc-950/95 border border-zinc-800 text-zinc-300 font-sans backdrop-blur-md">
                            {selectedApp ? (
                                <>
                                    {(selectedApp.html || selectedApp.box || selectedApp.todo) && (
                                        <>
                                            <ContextMenuItem
                                                className="cursor-pointer focus:bg-zinc-850 focus:text-white"
                                                onSelect={() => handleMenuAction(selectedAppId, 'edit')}
                                            >
                                                {selectedApp.box ? 'Edit Box' : selectedApp.todo ? 'Edit To-Do List' : 'Edit Source'}
                                            </ContextMenuItem>
                                            <ContextMenuSeparator className="bg-zinc-800" />
                                        </>
                                    )}
                                    {(selectedApp.dialogEvent && selectedApp.dialogLabel) && (
                                        <>
                                            <ContextMenuItem
                                                className="cursor-pointer focus:bg-zinc-850 focus:text-white"
                                                onSelect={() => {
                                                    if (selectedApp.dialogEvent) {
                                                        handleMenuAction(selectedAppId, 'trigger-dialog:' + selectedApp.dialogEvent);
                                                    }
                                                }}
                                            >
                                                {selectedApp.dialogLabel}
                                            </ContextMenuItem>
                                            <ContextMenuSeparator className="bg-zinc-800" />
                                        </>
                                    )}
                                    <ContextMenuItem
                                        className="cursor-pointer focus:bg-zinc-850 focus:text-white"
                                        onSelect={() => handleMenuAction(selectedAppId, 'bring-to-front')}
                                    >
                                        Bring to Front
                                    </ContextMenuItem>
                                    <ContextMenuItem
                                        className="cursor-pointer focus:bg-zinc-850 focus:text-white"
                                        onSelect={() => handleMenuAction(selectedAppId, 'send-to-back')}
                                    >
                                        Send to Back
                                    </ContextMenuItem>
                                    <ContextMenuSeparator className="bg-zinc-800" />
                                    <ContextMenuItem
                                        className="cursor-pointer focus:bg-zinc-850 focus:text-white"
                                        onSelect={() => handleMenuAction(selectedAppId, 'center')}
                                    >
                                        Center Source
                                    </ContextMenuItem>
                                    <ContextMenuItem
                                        className="cursor-pointer focus:bg-zinc-850 focus:text-white"
                                        onSelect={() => handleMenuAction(selectedAppId, 'reset-scale')}
                                    >
                                        Reset Scale
                                    </ContextMenuItem>
                                    <ContextMenuItem
                                        className="cursor-pointer focus:bg-zinc-850 focus:text-white"
                                        onSelect={() => handleMenuAction(selectedAppId, 'reset-rotation')}
                                    >
                                        Reset Rotation
                                    </ContextMenuItem>
                                    <ContextMenuItem
                                        className="cursor-pointer focus:bg-zinc-850 focus:text-white"
                                        onSelect={() => handleMenuAction(selectedAppId, 'reset-transform')}
                                    >
                                        Reset Transform
                                    </ContextMenuItem>
                                    <ContextMenuSeparator className="bg-zinc-800" />
                                    <ContextMenuItem
                                        className="cursor-pointer text-red-400 focus:bg-red-950/40 focus:text-red-300"
                                        onSelect={() => handleMenuAction(selectedAppId, 'delete')}
                                    >
                                        Delete Source
                                    </ContextMenuItem>
                                </>
                            ) : (
                                // Right-clicked the background with no source selected
                                <ContextMenuItem disabled className="text-zinc-500 text-xs cursor-default">
                                    No source selected
                                </ContextMenuItem>
                            )}
                        </ContextMenuContent>
                    </ContextMenu>
                </>}
            </div>

            {/* Edit mode toggle */}
            {isEditing && !openWithY && dialog === '' && (CustomMenu ? CustomMenu : <div
                style={
                    {
                        zIndex: 999999
                    }
                }
                className={
                    clsx(
                        "fixed bottom-2 right-2",
                    )
                }>
                <div className='flex items-center justify-center gap-2'>
                    <Button
                        onPointerDown={() => {
                            setSearchQuery('');
                            setShowTaskDialog(true);
                        }}
                        className='w-fit px-2.5'>
                        <AlarmCheck />
                    </Button>
                    <Button
                        onClick={(e) => {
                            setIsEditing(false);
                            setOpenWithY(false);
                        }}
                        className='flex items-center justify-center cursor-pointer'>
                        <Check />
                        Done Editing
                    </Button>
                    <Dropdown
                        content={[
                            ...AppRegistry.map((app) => {
                                return {
                                    content: <div> Add {app.name} </div>,
                                    shortcut: app.Icon,
                                    children: null,
                                    separator: false,
                                    trigger: () => {
                                        setAppsState((appsState: OverlayApps[]) => [...appsState, {
                                            id: uuidv4(),
                                            appname: app.name,
                                            ...(app.dialogLabel && { dialogLabel: app.dialogLabel }),
                                            ...(app.dialogEvent && { dialogEvent: app.dialogEvent }),
                                            data: {},
                                            App: app.App,
                                            pos: {
                                                x: 0,
                                                y: 0
                                            },
                                            rotation: 0,
                                            scale: 1
                                        }])
                                    }
                                }
                            }),
                            {
                                content: <div> Add HTML </div>,
                                shortcut: <Code size={16} />,
                                children: null,
                                separator: false,
                                trigger: () => {
                                    setAddSourceContent('');
                                    setAddSourceType('html');
                                }
                            },
                            {
                                content: <div> Add Box </div>,
                                shortcut: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}><rect x="3" y="3" width="18" height="18" rx="2" /></svg>,
                                children: null,
                                separator: false,
                                trigger: () => {
                                    setBoxWidth('200');
                                    setBoxHeight('200');
                                    setBoxColor('#3b82f6');
                                    setBoxOpacity('1');
                                    setAddBoxOpen(true);
                                }
                            },
                            {
                                content: <div> Add ToDo List </div>,
                                shortcut: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}><path d="M9 11l3 3L22 4" /><rect x="1" y="4" width="22" height="16" rx="2" /></svg>,
                                children: null,
                                separator: false,
                                trigger: () => {
                                    setEditingAppId(null);
                                    setAddSourceContent('# To-Do List\n\n- [ ] Task 1\n- [ ] Task 2\n- [ ] Task 3');
                                    setAddSourceType('todo');
                                }
                            },
                        ]}
                    >
                        <Button className='w-fit h-fit rounded-full p-2' variant={"secondary"}>
                            <Plus />
                        </Button>
                    </Dropdown>
                    <Dropdown
                        content={[
                            ...(typeof window !== 'undefined' && !!(window as any).__TAURI__) ? [{
                                content: <div> Local Models </div>,
                                shortcut: <HardDrive size={16} />,
                                children: null,
                                separator: false,
                                trigger: async () => {
                                    setShowLocalModelDialog(true);
                                }
                            }] : [],
                            {
                                content: <div> Credentials </div>,
                                shortcut: <Key size={16} />,
                                children: null,
                                separator: false,
                                trigger: () => {
                                    setShowCredentialsDialog(true);
                                }
                            },
                            {
                                content: <div> Custom Endpoints </div>,
                                shortcut: <Globe size={16} />,
                                children: null,
                                separator: false,
                                trigger: () => {
                                    setShowCustomEndpointDialog(true);
                                }
                            },
                            {
                                content: <div> MCP Servers </div>,
                                shortcut: <svg fill="currentColor" fillRule="evenodd" height="1.25em" viewBox="0 0 24 24" width="1.25em" xmlns="http://www.w3.org/2000/svg">
                                    <title>ModelContextProtocol</title>
                                    <path d="M15.688 2.343a2.588 2.588 0 00-3.61 0l-9.626 9.44a.863.863 0 01-1.203 0 .823.823 0 010-1.18l9.626-9.44a4.313 4.313 0 016.016 0 4.116 4.116 0 011.204 3.54 4.3 4.3 0 013.609 1.18l.05.05a4.115 4.115 0 010 5.9l-8.706 8.537a.274.274 0 000 .393l1.788 1.754a.823.823 0 010 1.18.863.863 0 01-1.203 0l-1.788-1.753a1.92 1.92 0 010-2.754l8.706-8.538a2.47 2.47 0 000-3.54l-.05-.049a2.588 2.588 0 00-3.607-.003l-7.172 7.034-.002.002-.098.097a.863.863 0 01-1.204 0 .823.823 0 010-1.18l7.273-7.133a2.47 2.47 0 00-.003-3.537z" />
                                    <path d="M14.485 4.703a.823.823 0 000-1.18.863.863 0 00-1.204 0l-7.119 6.982a4.115 4.115 0 000 5.9 4.314 4.314 0 006.016 0l7.12-6.982a.823.823 0 000-1.18.863.863 0 00-1.204 0l-7.119 6.982a2.588 2.588 0 01-3.61 0 2.47 2.47 0 010-3.54l7.12-6.982z" /></svg>,
                                children: null,
                                separator: false,
                                trigger: () => {
                                    setShowMcpDialog(true);
                                }
                            },
                            {
                                content: <div> View Repository </div>,
                                shortcut: <GitBranch size={16} />,
                                children: null,
                                separator: false,
                                trigger: () => {
                                    setIsEditing(false);
                                    if (isTauri) {
                                        openUrl(Repository || 'https://github.com/openchad/openchad')
                                    } else {
                                        window.open(Repository || 'https://github.com/openchad/openchad', '_blank')
                                    }
                                }
                            },
                            {
                                content: <div> Join Our Discord </div>,
                                shortcut: <svg className="cursor-pointer rounded-full w-4 h-4 flex items-center overflow-hidden relative" width="64px" height="64px" viewBox="0 -28.5 256 256" version="1.1" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid" fill="#000000">
                                    <g id="SVGRepo_bgCarrier" />
                                    <g id="SVGRepo_tracerCarrier" />
                                    <g id="SVGRepo_iconCarrier"> <g>
                                        <path d="M216.856339,16.5966031 C200.285002,8.84328665 182.566144,3.2084988 164.041564,0 C161.766523,4.11318106 159.108624,9.64549908 157.276099,14.0464379 C137.583995,11.0849896 118.072967,11.0849896 98.7430163,14.0464379 C96.9108417,9.64549908 94.1925838,4.11318106 91.8971895,0 C73.3526068,3.2084988 55.6133949,8.86399117 39.0420583,16.6376612 C5.61752293,67.146514 -3.4433191,116.400813 1.08711069,164.955721 C23.2560196,181.510915 44.7403634,191.567697 65.8621325,198.148576 C71.0772151,190.971126 75.7283628,183.341335 79.7352139,175.300261 C72.104019,172.400575 64.7949724,168.822202 57.8887866,164.667963 C59.7209612,163.310589 61.5131304,161.891452 63.2445898,160.431257 C105.36741,180.133187 151.134928,180.133187 192.754523,160.431257 C194.506336,161.891452 196.298154,163.310589 198.110326,164.667963 C191.183787,168.842556 183.854737,172.420929 176.223542,175.320965 C180.230393,183.341335 184.861538,190.991831 190.096624,198.16893 C211.238746,191.588051 232.743023,181.531619 254.911949,164.955721 C260.227747,108.668201 245.831087,59.8662432 216.856339,16.5966031 Z M85.4738752,135.09489 C72.8290281,135.09489 62.4592217,123.290155 62.4592217,108.914901 C62.4592217,94.5396472 72.607595,82.7145587 85.4738752,82.7145587 C98.3405064,82.7145587 108.709962,94.5189427 108.488529,108.914901 C108.508531,123.290155 98.3405064,135.09489 85.4738752,135.09489 Z M170.525237,135.09489 C157.88039,135.09489 147.510584,123.290155 147.510584,108.914901 C147.510584,94.5396472 157.658606,82.7145587 170.525237,82.7145587 C183.391518,82.7145587 193.761324,94.5189427 193.539891,108.914901 C193.539891,123.290155 183.391518,135.09489 170.525237,135.09489 Z" fill="currentColor" fillRule="nonzero"> </path> </g> </g>
                                </svg>,
                                children: null,
                                separator: false,
                                trigger: () => {
                                    setIsEditing(false);
                                    if (isTauri) {
                                        openUrl('https://discord.gg/JWeqhecqBD')
                                    } else {
                                        window.open('https://discord.gg/JWeqhecqBD', '_blank')
                                    }
                                }
                            },
                        ]}>
                        <Button className='w-fit h-fit rounded-full p-2' variant={"secondary"}>
                            <Settings />
                        </Button>
                    </Dropdown>

                </div>
            </div>)}
            <DialogUI open={showCredentialsDialog} onOpenChange={setShowCredentialsDialog}>
                <DialogContent className="max-w-4xl h-[80vh] flex flex-col border-accent/20 bg-card p-0 overflow-hidden shadow-2xl">
                    <DialogHeader>
                        <DialogTitle className="hidden">
                            Credentials
                        </DialogTitle>
                    </DialogHeader>
                    <Credentials isOpen={showCredentialsDialog} />
                </DialogContent>
            </DialogUI>
            <DialogUI open={showLocalModelDialog} onOpenChange={setShowLocalModelDialog}>
                <DialogContent className="max-w-4xl h-[80vh] flex flex-col border-accent/20 bg-card p-0 overflow-hidden shadow-2xl">
                    <DialogHeader>
                        <DialogTitle className="hidden">
                            Local Models
                        </DialogTitle>
                    </DialogHeader>
                    <LocalModel
                        selectModel={selectModel}
                        isOpen={showLocalModelDialog}
                        addLocalModel={addLocalModel}
                        deleteLocalModel={deleteLocalModel}
                    />
                </DialogContent>
            </DialogUI>
            <DialogUI open={showMcpDialog} onOpenChange={setShowMcpDialog}>
                <DialogContent className="max-w-4xl h-[80vh] flex flex-col border-accent/20 bg-card p-0 overflow-hidden shadow-2xl">
                    <DialogHeader>
                        <DialogTitle className="hidden">
                            MCP Servers
                        </DialogTitle>
                    </DialogHeader>
                    <McpServers
                        isOpen={showMcpDialog}
                        mcpStatuses={mcpStatuses}
                    />
                </DialogContent>
            </DialogUI>
            <DialogUI open={showCustomEndpointDialog} onOpenChange={setShowCustomEndpointDialog}>
                <DialogContent className="max-w-4xl h-[80vh] flex flex-col border-accent/20 bg-card p-0 overflow-hidden shadow-2xl">
                    <DialogHeader>
                        <DialogTitle className="hidden">
                            Custom Endpoints
                        </DialogTitle>
                    </DialogHeader>
                    <CustomEndpoint
                        endpoints={settings["openchad/ProxyModelProvider/custom.endpoints"]?.value}
                        addEndpoint={addEndpoint}
                        deleteEndpoint={deleteEndpoint}
                    />
                </DialogContent>
            </DialogUI>
            {(isEditing || isCreateTask) && setupModel && <>
                <div className='fixed w-[100vw] h-[100vh] left-0 top-0 z-50 bg-black/50 flex items-center justify-center'>
                    <div className='w-[520px] bg-card border border-[hsl(var(--chat-border))] rounded-lg shadow-2xl flex flex-col overflow-hidden'>
                        {/* Header */}
                        <div className='px-6 pt-6 pb-4 border-b border-[hsl(var(--chat-border))]'>
                            <h1 className='text-lg font-semibold font-funnel tracking-tight'>Setup Model</h1>
                            <p className='text-sm text-muted-foreground mt-0.5'>
                                Choose how you want to run your AI model
                            </p>
                        </div>
                        {/* Options */}
                        <div className='flex flex-col gap-3 p-6'>
                            {/* Local Model */}
                            <button
                                onClick={() => setShowLocalModelDialog(true)}
                                className='group w-full text-left p-4 border border-[hsl(var(--chat-border))] rounded-lg hover:border-primary/50 hover:bg-primary/5 transition-all duration-200'>
                                <div className='flex items-start gap-4'>
                                    <div className='mt-0.5 p-2 rounded-md bg-muted group-hover:bg-primary/10 transition-colors'>
                                        {/* CPU / local icon */}
                                        <svg className='w-5 h-5 text-muted-foreground group-hover:text-primary transition-colors' fill='none' viewBox='0 0 24 24' stroke='currentColor' strokeWidth={1.5}>
                                            <path strokeLinecap='round' strokeLinejoin='round' d='M8.25 3v1.5M4.5 8.25H3m18 0h-1.5M4.5 12H3m18 0h-1.5m-15 3.75H3m18 0h-1.5M8.25 19.5V21M12 3v1.5m0 15V21m3.75-18v1.5m0 15V21m-9-1.5h10.5a2.25 2.25 0 0 0 2.25-2.25V6.75a2.25 2.25 0 0 0-2.25-2.25H6.75A2.25 2.25 0 0 0 4.5 6.75v10.5a2.25 2.25 0 0 0 2.25 2.25Zm.75-12h9v9h-9v-9Z' />
                                        </svg>
                                    </div>
                                    <div className='flex-1'>
                                        <div className='flex items-center justify-between'>
                                            <span className='text-sm font-medium'>Import Local Model</span>
                                            <span className='text-xs text-muted-foreground bg-muted px-2 py-0.5 rounded-full'>Offline</span>
                                        </div>
                                        <p className='text-xs text-muted-foreground mt-1 leading-relaxed'>
                                            Run models entirely on your device, no internet required. Supports <span className='text-foreground/70 font-medium'>.gguf</span> (llama.cpp) and <span className='text-foreground/70 font-medium'>.mlx</span> (Apple Silicon) formats.
                                        </p>
                                    </div>
                                </div>
                            </button>
                            {/* API Credentials */}
                            <button
                                onClick={() => setShowCredentialsDialog(true)}
                                className='group w-full text-left p-4 border border-[hsl(var(--chat-border))] rounded-lg hover:border-primary/50 hover:bg-primary/5 transition-all duration-200'>
                                <div className='flex items-start gap-4'>
                                    <div className='mt-0.5 p-2 rounded-md bg-muted group-hover:bg-primary/10 transition-colors'>
                                        {/* Key icon */}
                                        <svg className='w-5 h-5 text-muted-foreground group-hover:text-primary transition-colors' fill='none' viewBox='0 0 24 24' stroke='currentColor' strokeWidth={1.5}>
                                            <path strokeLinecap='round' strokeLinejoin='round' d='M15.75 5.25a3 3 0 0 1 3 3m3 0a6 6 0 0 1-7.029 5.912c-.563-.097-1.159.026-1.563.43L10.5 17.25H8.25v2.25H6v2.25H2.25v-2.818c0-.597.237-1.17.659-1.591l6.499-6.499c.404-.404.527-1 .43-1.563A6 6 0 0 1 21.75 8.25Z' />
                                        </svg>
                                    </div>
                                    <div className='flex-1'>
                                        <div className='flex items-center justify-between'>
                                            <span className='text-sm font-medium'>Setup API Credentials</span>
                                            <span className='text-xs text-muted-foreground bg-muted px-2 py-0.5 rounded-full'>Cloud</span>
                                        </div>
                                        <p className='text-xs text-muted-foreground mt-1 leading-relaxed'>
                                            Connect to hosted model providers using your API key.
                                        </p>
                                        <div className='flex items-center gap-1.5 mt-2.5 flex-wrap'>
                                            {['OpenAI', 'Anthropic', 'OpenRouter', 'Gemini'].map((p) => (
                                                <span key={p} className='text-[11px] text-muted-foreground border border-[hsl(var(--chat-border))] px-2 py-0.5 rounded-full'>
                                                    {p}
                                                </span>
                                            ))}
                                            <span className='text-[11px] text-muted-foreground px-1'>+more</span>
                                        </div>
                                    </div>
                                </div>
                            </button>
                            <button
                                onClick={() => setShowCustomEndpointDialog(true)}
                                className='group w-full text-left p-4 border border-[hsl(var(--chat-border))] rounded-lg hover:border-primary/50 hover:bg-primary/5 transition-all duration-200'>
                                <div className='flex items-start gap-4'>
                                    <div className='mt-0.5 p-2 rounded-md bg-muted group-hover:bg-primary/10 transition-colors'>
                                        {/* Network/proxy icon */}
                                        <svg className='w-5 h-5 text-muted-foreground group-hover:text-primary transition-colors' fill='none' viewBox='0 0 24 24' stroke='currentColor' strokeWidth={1.5}>
                                            <path strokeLinecap='round' strokeLinejoin='round' d='M12 21a9.004 9.004 0 0 0 8.716-6.747M12 21a9.004 9.004 0 0 1-8.716-6.747M12 21c2.485 0 4.5-4.03 4.5-9S14.485 3 12 3m0 18c-2.485 0-4.5-4.03-4.5-9S9.515 3 12 3m0 0a8.997 8.997 0 0 1 7.843 4.582M12 3a8.997 8.997 0 0 0-7.843 4.582m15.686 0A11.953 11.953 0 0 1 12 10.5c-2.998 0-5.74-1.1-7.843-2.918m15.686 0A8.959 8.959 0 0 1 21 12c0 .778-.099 1.533-.284 2.253M3.284 14.253A8.959 8.959 0 0 1 3 12c0-1.064.184-2.084.52-3.036' />
                                        </svg>
                                    </div>
                                    <div className='flex-1'>
                                        <div className='flex items-center justify-between'>
                                            <span className='text-sm font-medium'>Proxy / Custom Endpoint</span>
                                            <span className='text-xs text-muted-foreground bg-muted px-2 py-0.5 rounded-full'>Self-hosted</span>
                                        </div>
                                        <p className='text-xs text-muted-foreground mt-1 leading-relaxed'>
                                            Point to any OpenAI-compatible base URL  ideal for self-hosted inference servers or corporate proxies.
                                        </p>
                                        <div className='flex items-center gap-1.5 mt-2.5 flex-wrap'>
                                            {['Ollama', 'LM Studio', 'vLLM', 'koboldcpp'].map((p) => (
                                                <span key={p} className='text-[11px] text-muted-foreground border border-[hsl(var(--chat-border))] px-2 py-0.5 rounded-full'>
                                                    {p}
                                                </span>
                                            ))}
                                            <span className='text-[11px] text-muted-foreground px-1'>+more</span>
                                        </div>
                                    </div>
                                </div>
                            </button>
                        </div>
                        {/* Footer */}
                        <div className='px-6 pb-5 flex items-center justify-between'>
                            <p className='text-xs text-muted-foreground'>You can change this later in settings</p>
                            <button
                                onClick={() => {
                                    setSetupModel(false);
                                }}
                                className='text-xs text-muted-foreground hover:text-foreground transition-colors'>
                                Skip for now →
                            </button>
                        </div>
                    </div>
                </div>
                <div data-tauri-drag-region className='fixed w-[100vw] h-[5vh] left-0 top-0 z-50 bg-transparent' />
            </>
            }
            {/* ─── Add HTML / MDX Source Dialog ─── */}
            {
                <DialogUI open={showTaskDialog} onOpenChange={setShowTaskDialog}>
                    <DialogContent className="max-w-4xl h-[80vh] flex flex-col border-accent/20 bg-card p-0 overflow-hidden shadow-2xl">
                        <DialogHeader className="px-6">
                            <DialogTitle className="text-lg font-medium pt-10 text-foreground/90">
                                <div className="relative w-full border border-[hsl(var(--chat-border))] flex items-center gap-2 bg-[hsl(var(--float))] rounded-full px-4 shadow-sm focus-within:ring-1 focus-within:ring-accent/30 transition-all">
                                    <Search className="w-4 h-4 text-muted-foreground" />
                                    <input
                                        placeholder="Search task..."
                                        className="bg-transparent border-none p-2 w-full h-10 focus-visible:ring-0 text-sm"
                                        value={searchQuery}
                                        onChange={(e) => setSearchQuery(e.target.value)}
                                        autoFocus
                                    />
                                </div>
                            </DialogTitle>
                        </DialogHeader>
                        <Tasks workspace={'global'} isOpen={showTaskDialog} setOpen={setShowTaskDialog} query={searchQuery} />
                    </DialogContent>
                </DialogUI>
            }
            {isEditing && <DialogUI open={addSourceType !== null} onOpenChange={(open) => { if (!open) closeDialog(); }}>
                <DialogContent className="max-w-2xl flex flex-col border-accent/20 bg-card p-0 overflow-hidden shadow-2xl">
                    <DialogHeader className="px-6 pt-5 pb-3 border-b border-[hsl(var(--chat-border))]">
                        <DialogTitle className="text-base font-semibold tracking-tight">
                            {editingAppId
                                ? `Edit ${addSourceType === 'todo' ? 'To-Do List' : addSourceType?.toUpperCase() + ' Source'}`
                                : `Add ${addSourceType === 'todo' ? 'To-Do List' : addSourceType?.toUpperCase() + ' Source'}`}
                        </DialogTitle>
                    </DialogHeader>
                    <div className="flex flex-col gap-4 p-6">
                        {/* Live preview */}
                        {addSourceContent.trim() && (
                            <div className="border border-[hsl(var(--chat-border))] rounded-lg p-4 bg-background max-h-48 overflow-auto flex flex-col items-start">
                                <p className="text-[10px] uppercase tracking-widest text-muted-foreground mb-2">Preview</p>
                                <div className="border border-dashed border-zinc-700 p-2 rounded w-fit h-fit bg-zinc-950/50">
                                    {addSourceType === 'html' ? (
                                        <div className="w-fit h-fit" dangerouslySetInnerHTML={{ __html: addSourceContent }} />
                                    ) : addSourceType === 'todo' ? (
                                        (() => { const Preview = createTodoListApp(addSourceContent); return <Preview />; })()
                                    ) : (
                                        <div className="w-fit h-fit prose prose-invert prose-sm max-w-none">
                                            <Markdown rehypePlugins={[rehypeRaw, rehypeStyleToObject]} remarkPlugins={[remarkGfm]}>
                                                {addSourceContent}
                                            </Markdown>
                                        </div>
                                    )}
                                </div>
                            </div>
                        )}
                        {/* Code editor textarea */}
                        <textarea
                            style={
                                {
                                    zIndex: 999999999,
                                }
                            }
                            value={addSourceContent}
                            onChange={(e) => setAddSourceContent(e.target.value)}
                            placeholder={addSourceType === 'html'
                                ? '<div style="color: white; font-size: 24px;">\n  Hello World\n</div>'
                                : addSourceType === 'todo'
                                ? '# My Tasks\n\n- [ ] Task 1\n- [x] Done task\n- [ ] Task 3'
                                : '# Hello World\n\nThis is **MDX** content with <span style="color:cyan">inline HTML</span>.'}
                            className="w-full relative min-h-[200px] max-h-[400px] resize-y rounded-lg border border-[hsl(var(--chat-border))] bg-background p-4 font-mono text-sm text-foreground placeholder:text-muted-foreground/50 focus:outline-none focus:ring-1 focus:ring-primary/50"
                            spellCheck={false}
                            autoFocus
                        />
                        <div className="flex items-center justify-between">
                            <p className="text-xs text-muted-foreground">
                                {addSourceType === 'html'
                                    ? 'Paste any valid HTML.'
                                    : addSourceType === 'todo'
                                    ? 'Use # Title for heading, - [ ] Task for items, - [x] Task for completed.'
                                    : 'Write React Markdown.'}
                            </p>
                            <div className="flex items-center gap-2">
                                <Button
                                    variant="secondary"
                                    className="text-sm"
                                    onClick={closeDialog}
                                >
                                    Cancel
                                </Button>
                                <Button
                                    className="text-sm"
                                    disabled={!addSourceContent.trim()}
                                    onClick={() => {
                                        const content = addSourceContent.trim();
                                        if (!content) return;

                                        const isTodo = addSourceType === 'todo';
                                        const finalContent = isTodo ? normalizeTodoListMarkdown(content) : content;
                                        const App = isTodo
                                            ? createTodoListApp(finalContent)
                                            : createHtmlSourceApp(finalContent);

                                        if (editingAppId) {
                                            setAppsState((prev: OverlayApps[]) =>
                                                prev.map(a => a.id === editingAppId ? {
                                                    ...a,
                                                    App,
                                                    html: !isTodo ? finalContent : undefined,
                                                    todo: isTodo ? finalContent : undefined,
                                                    data: undefined,
                                                } : a)
                                            );
                                        } else {
                                            const newApp: OverlayApps = {
                                                id: uuidv4(),
                                                App,
                                                pos: { x: 0, y: 0 },
                                                rotation: 0,
                                                scale: 1,
                                                html: !isTodo ? finalContent : undefined,
                                                todo: isTodo ? finalContent : undefined,
                                            };
                                            setAppsState((prev: OverlayApps[]) => [...prev, newApp]);
                                        }
                                        closeDialog();
                                    }}
                                >
                                    {editingAppId ? 'Save Changes' : 'Add Source'}
                                </Button>
                            </div>
                        </div>
                    </div>
                </DialogContent>
            </DialogUI>}
            {isEditing && <DialogUI open={addBoxOpen} onOpenChange={(open) => { if (!open) { setAddBoxOpen(false); setEditingBoxId(null); } }}>
                <DialogContent className="max-w-sm flex flex-col border-accent/20 bg-card p-0 overflow-hidden shadow-2xl">
                    <DialogHeader className="px-6 pt-5 pb-3 border-b border-[hsl(var(--chat-border))]">
                        <DialogTitle className="text-base font-semibold tracking-tight">{editingBoxId ? 'Edit Box' : 'Add Box'}</DialogTitle>
                    </DialogHeader>
                    <div className="flex flex-col gap-4 p-6">
                        {/* Preview */}
                        <div className="flex items-center justify-center border border-dashed border-zinc-700 rounded-lg bg-zinc-950/50 p-4" style={{ minHeight: 80 }}>
                            <div style={{
                                width: Math.min(Math.max(Number(boxWidth) || 200, 20), 260),
                                height: Math.min(Math.max(Number(boxHeight) || 200, 20), 80),
                                backgroundColor: boxColor,
                                opacity: Math.min(Math.max(Number(boxOpacity) || 1, 0), 1),
                                borderRadius: 4,
                                transition: 'all 0.15s'
                            }} />
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                            <div className="flex flex-col gap-1">
                                <label className="text-xs text-muted-foreground">Width (px)</label>
                                <input
                                    type="number" min={1}
                                    value={boxWidth}
                                    onChange={e => setBoxWidth(e.target.value)}
                                    placeholder="200"
                                    className="rounded-md border border-[hsl(var(--chat-border))] bg-background px-3 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-primary/50"
                                />
                            </div>
                            <div className="flex flex-col gap-1">
                                <label className="text-xs text-muted-foreground">Height (px)</label>
                                <input
                                    type="number" min={1}
                                    value={boxHeight}
                                    onChange={e => setBoxHeight(e.target.value)}
                                    placeholder="200"
                                    className="rounded-md border border-[hsl(var(--chat-border))] bg-background px-3 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-primary/50"
                                />
                            </div>
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                            <div className="flex flex-col gap-1">
                                <label className="text-xs text-muted-foreground">Color</label>
                                <div className="flex items-center gap-2">
                                    <input
                                        type="color"
                                        value={boxColor}
                                        onChange={e => setBoxColor(e.target.value)}
                                        className="w-8 h-8 rounded cursor-pointer border border-[hsl(var(--chat-border))] bg-transparent p-0.5"
                                    />
                                    <input
                                        type="text"
                                        value={boxColor}
                                        onChange={e => setBoxColor(e.target.value)}
                                        className="flex-1 rounded-md border border-[hsl(var(--chat-border))] bg-background px-3 py-1.5 text-sm font-mono focus:outline-none focus:ring-1 focus:ring-primary/50"
                                    />
                                </div>
                            </div>
                            <div className="flex flex-col gap-1">
                                <label className="text-xs text-muted-foreground">Opacity (0–1)</label>
                                <input
                                    type="number" min={0} max={1} step={0.05}
                                    value={boxOpacity}
                                    onChange={e => setBoxOpacity(e.target.value)}
                                    placeholder="1"
                                    className="rounded-md border border-[hsl(var(--chat-border))] bg-background px-3 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-primary/50"
                                />
                            </div>
                        </div>
                        <div className="flex items-center justify-end gap-2 pt-1">
                            <Button variant="secondary" className="text-sm" onClick={() => { setAddBoxOpen(false); setEditingBoxId(null); }}>Cancel</Button>
                            <Button className="text-sm" onClick={() => {
                                const w = Math.max(Number(boxWidth) || 200, 1);
                                const h = Math.max(Number(boxHeight) || 200, 1);
                                const c = boxColor || '#3b82f6';
                                const o = Math.min(Math.max(Number(boxOpacity) ?? 1, 0), 1);
                                if (editingBoxId) {
                                    setAppsState((prev: OverlayApps[]) =>
                                        prev.map(a => a.id === editingBoxId ? {
                                            ...a,
                                            App: createBoxApp(w, h, c, o),
                                            box: { width: w, height: h, color: c, opacity: o },
                                        } : a)
                                    );
                                    setEditingBoxId(null);
                                } else {
                                    const newApp: OverlayApps = {
                                        id: uuidv4(),
                                        App: createBoxApp(w, h, c, o),
                                        pos: { x: 0, y: 0 },
                                        rotation: 0,
                                        scale: 1,
                                        box: { width: w, height: h, color: c, opacity: o },
                                    };
                                    setAppsState((prev: OverlayApps[]) => [...prev, newApp]);
                                }
                                setAddBoxOpen(false);
                            }}>{editingBoxId ? 'Save Changes' : 'Add Box'}</Button>
                        </div>
                    </div>
                </DialogContent>
            </DialogUI>}

            <TaskBarAgent />
        </div>
    )
}
