import { useCallback, useEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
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
import { TrayIcon } from '@tauri-apps/api/tray';

const isTauri = typeof window !== "undefined" && !!(window as any).__TAURI__;

import { getAllWebviews, getCurrentWebview, Webview } from '@tauri-apps/api/webview'

import { register, unregister, isRegistered } from "@tauri-apps/plugin-global-shortcut"
import { getCurrentWindow, cursorPosition, currentMonitor, Window as TauriWindow } from '@tauri-apps/api/window';
import type { Monitor } from '@tauri-apps/api/window';
import { LogicalSize, LogicalPosition } from '@tauri-apps/api/dpi';

let shortcutPromiseChain = Promise.resolve();




import { hideSplashScreen } from "vite-plugin-splash-screen/runtime";
import LocalModel from './components/localmodel'
import Credentials from './components/credentials'
import CustomEndpoint from './components/customendpoint'
import McpServers from './components/mcp'
import { useGlobal } from './components/useGlobal'
import { Button, Spinner } from './ui'
import { AlarmCheck, Check, Code, Drama, GitBranch, Globe, HardDrive, Key, ListTodo, Plus, Search, Settings, X, Info, Wrench, Copy, Volume2, VolumeX } from 'lucide-react'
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
import { useDatabase, generateIdFromString, type IAgent, AsyncLock } from './index'
import Chat from './components/chat'
import AgentDialog from './components/AgentDialog'
import Agents from './components/Agents'
import { createWebview, OverlayAppIdContext, selectModel, sleep, type Model } from './utils'
import { useDatabaseImpl } from './components/useDatabase'
import { sha256 } from 'js-sha256'
import TaskBarAgent from './TaskBarAgent'
import TimerApp from './TimerApp'
import StopwatchApp from './StopwatchApp'
import { createTodoListApp, normalizeTodoListMarkdown } from './TodoListApp'
import { createBrowserApp, BrowserApp } from './BrowserOverlay'
import { invoke } from '@tauri-apps/api/core'
import Tools from './components/Tools'
import { Editor, type OnMount } from "monaco";
import type * as Monaco from 'monaco-editor';
import { Toaster } from "./components/ui/sonner";
import { toast } from 'sonner'



export type OverlayApp = {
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
    browser?: { width: number; height: number; opacity: number; contentProtection?: boolean; invisible?: boolean; url?: string; css?: string };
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

const normalizeUrl = (input: string): string => {
    const trimmed = input.trim()
    if (!trimmed) return ''

    // Already has a protocol — use as-is
    if (/^https?:\/\//i.test(trimmed)) return trimmed

    // Looks like a bare domain or domain+path (no spaces, has a dot, valid chars)
    // e.g. "github.com", "github.com/user/repo", "www.example.co.uk"
    const looksLikeDomain =
        !trimmed.includes(' ') &&
        /^[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)+([/?#].*)?$/.test(trimmed)

    if (looksLikeDomain) return `https://${trimmed}`

    // Everything else → Google search
    return `https://www.google.com/search?q=${encodeURIComponent(trimmed)}`
}


// ============================================================================
// OverlayAppItem — memoized per-app wrapper with drag / rotate / scale
// All interactions mutate DOM refs directly (zero re-renders during gesture).
// Values are committed to state only on pointer-up.
// ============================================================================

interface OverlayAppItemProps {
    contentProtectedWindowRef: RefObject<TauriWindow | null>,
    browserWindowRef: RefObject<TauriWindow | null>,
    monitorRef: RefObject<Monitor | null>,
    app: OverlayApp;
    isEditing: boolean;
    isSelected: boolean;
    onSelect: () => void;
    onUpdate: (id: string, patch: Partial<OverlayApp>) => void;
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
    contentProtectedWindowRef,
    browserWindowRef,
    monitorRef,
    isEditing,
    isSelected,
    onSelect,
    onUpdate,
}: OverlayAppItemProps) {
    const containerRef = useRef<HTMLDivElement>(null);
    const [isHovered, setIsHovered] = useState(false);

    // Live mutable transform values (never trigger re-renders)
    const live = useRef({
        x: app.pos.x,
        y: app.pos.y,
        rotation: app.rotation,
        scale: app.scale,
        width: app.browser?.width ?? 500,
        height: app.browser?.height ?? 500
    });

    // Keep live ref in sync when committed state changes (e.g. from another source)
    useEffect(() => {
        live.current = {
            x: app.pos.x,
            y: app.pos.y,
            rotation: app.rotation,
            scale: app.scale,
            width: app.browser?.width ?? 500,
            height: app.browser?.height ?? 500
        };
        applyTransform();
    }, [app.pos.x, app.pos.y, app.rotation, app.scale, app.browser?.width, app.browser?.height]);

    const applyTransform = useCallback(() => {
        const el = containerRef.current;
        if (!el) return;
        const { x, y, rotation, scale, width, height } = live.current;
        el.style.left = `calc(50% + ${x}px)`;
        el.style.top = `calc(50% + ${y}px)`;
        el.style.transform = `translate(-50%, -50%) rotate(${rotation}deg) scale(${scale})`;

        if (app.browser) {
            const inner = el.querySelector('.browser-app-content') as HTMLElement;
            if (inner) {
                inner.style.width = `${width}px`;
                inner.style.height = `${height}px`;
            }
        }
    }, [app.browser]);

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
        const isRotate = e.altKey && !app.browser;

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
        const origWidth = live.current.width;
        const origHeight = live.current.height;
        const origX = live.current.x;
        const origY = live.current.y;
        const rad = live.current.rotation * Math.PI / 180;

        const startDist = Math.hypot(startX - cx, startY - cy);
        if (startDist === 0) return;

        const onMove = (ev: PointerEvent) => {
            if (app.browser) {
                const dx = ev.clientX - startX;
                const dy = ev.clientY - startY;

                // Project pointer offset into the element's local coordinate space
                // and divide by scale to get true pixel change
                let localDx = (dx * Math.cos(rad) + dy * Math.sin(rad)) / origScale;
                let localDy = (-dx * Math.sin(rad) + dy * Math.cos(rad)) / origScale;

                let dL = 0, dR = 0, dT = 0, dB = 0;
                if (['top-left', 'middle-left', 'bottom-left'].includes(handleName)) {
                    dL = localDx;
                }
                if (['top-right', 'middle-right', 'bottom-right'].includes(handleName)) {
                    dR = localDx;
                }
                if (['top-left', 'top-center', 'top-right'].includes(handleName)) {
                    dT = localDy;
                }
                if (['bottom-left', 'bottom-center', 'bottom-right'].includes(handleName)) {
                    dB = localDy;
                }

                // Enforce minimum width/height of 10px
                let newWidth = origWidth + (dR - dL);
                if (newWidth < 10) {
                    if (dL !== 0) {
                        dL = origWidth + dR - 10;
                    }
                    if (dR !== 0) {
                        dR = 10 + dL - origWidth;
                    }
                }

                let newHeight = origHeight + (dB - dT);
                if (newHeight < 10) {
                    if (dT !== 0) {
                        dT = origHeight + dB - 10;
                    }
                    if (dB !== 0) {
                        dB = 10 + dT - origHeight;
                    }
                }

                const finalWidth = origWidth + dR - dL;
                const finalHeight = origHeight + dB - dT;
                const shiftLocalX = (dL + dR) / 2;
                const shiftLocalY = (dT + dB) / 2;

                // Project the local shift back to screen/world space
                const shiftX = shiftLocalX * Math.cos(rad) - shiftLocalY * Math.sin(rad);
                const shiftY = shiftLocalX * Math.sin(rad) + shiftLocalY * Math.cos(rad);

                live.current.width = finalWidth;
                live.current.height = finalHeight;
                live.current.x = origX + shiftX;
                live.current.y = origY + shiftY;

                applyTransform();
            } else {
                const currentDist = Math.hypot(ev.clientX - cx, ev.clientY - cy);
                let newScale = origScale * (currentDist / startDist);
                newScale = Math.max(0.1, Math.min(10, newScale));
                live.current.scale = newScale;
                applyTransform();
            }
        };

        const onUp = () => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            if (app.browser) {
                onUpdate(app.id, {
                    pos: { x: live.current.x, y: live.current.y },
                    App: createBrowserApp(live.current.width, live.current.height, app.browser.opacity, contentProtectedWindowRef, browserWindowRef, monitorRef, app.browser.url, app.browser.css, app.browser.invisible, app.browser.contentProtection),
                    browser: {
                        ...app.browser,
                        width: live.current.width,
                        height: live.current.height,
                    }
                });
            } else {
                onUpdate(app.id, { scale: live.current.scale });
            }
        };

        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
    }, [app.id, app.browser, onUpdate, applyTransform]);

    // ---- Scale via Scroll Wheel (convenience secondary gesture) ----
    useEffect(() => {
        if (!isEditing) return;
        const el = containerRef.current;
        if (!el) return;

        const onWheel = (e: WheelEvent) => {
            e.preventDefault();
            e.stopPropagation();
            const delta = e.deltaY > 0 ? -0.05 : 0.05;
            if (app.browser) {
                const ratio = live.current.width / live.current.height;
                const change = delta * 100;
                const newWidth = Math.max(10, live.current.width + change);
                const newHeight = Math.max(10, newWidth / ratio);
                live.current.width = newWidth;
                live.current.height = newHeight;
                applyTransform();
                clearTimeout((onWheel as any)._t);
                (onWheel as any)._t = window.setTimeout(() => {
                    onUpdate(app.id, {
                        App: createBrowserApp(live.current.width, live.current.height, app.browser!.opacity, contentProtectedWindowRef, browserWindowRef, monitorRef, app.browser!.url, app.browser!.css, app.browser!.invisible, app.browser!.contentProtection),
                        browser: {
                            ...app.browser!,
                            width: live.current.width,
                            height: live.current.height,
                        }
                    });
                }, 150);
            } else {
                live.current.scale = Math.max(0.1, Math.min(10, live.current.scale + delta));
                applyTransform();
                // Debounced commit
                clearTimeout((onWheel as any)._t);
                (onWheel as any)._t = window.setTimeout(() => {
                    onUpdate(app.id, { scale: live.current.scale });
                }, 150);
            }
        };

        el.addEventListener('wheel', onWheel, { passive: false });
        return () => el.removeEventListener('wheel', onWheel);
    }, [isEditing, app.id, app.browser, onUpdate, applyTransform]);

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
                            {!app.browser && (
                                <>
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
                        </>
                    )}
                </div>
            )}
            {/* Disable pointer events on the inner app when editing so drag works */}
            <div style={{ pointerEvents: isEditing ? 'none' : 'auto' }}>
                {app.browser ? (
                    <BrowserApp
                        width={app.browser.width}
                        height={app.browser.height}
                        opacity={app.browser.opacity}
                        contentProtectedWindowRef={contentProtectedWindowRef}
                        browserWindowRef={browserWindowRef}
                        monitorRef={monitorRef}
                        url={app.browser.url}
                        css={app.browser.css}
                        invisible={app.browser.invisible}
                        contentProtection={app.browser.contentProtection}
                    />
                ) : (
                    <AppComponent
                        id={app.id}
                        data={app.data}
                        onUpdateData={(data: any) => {
                            const patch: Partial<OverlayApp> = { data };
                            if (app.todo !== undefined) {
                                patch.todo = data;
                            }
                            if (app.html !== undefined) {
                                patch.html = data;
                            }
                            onUpdate(app.id, patch);
                        }}
                    />
                )}
            </div>
        </div>
    );
    return content;
}, (prev, next) => {
    // Custom comparator: only re-render when this item's data actually changed.
    // For browser apps we compare individual browser fields rather than app.App
    // (which is always a new reference after createBrowserApp), so that changing
    // e.g. opacity only triggers a prop update on the stable BrowserApp instead
    // of a full unmount/remount.
    const browserSame = (
        prev.app.browser === next.app.browser || (
            prev.app.browser?.width === next.app.browser?.width &&
            prev.app.browser?.height === next.app.browser?.height &&
            prev.app.browser?.opacity === next.app.browser?.opacity &&
            prev.app.browser?.url === next.app.browser?.url &&
            prev.app.browser?.css === next.app.browser?.css &&
            prev.app.browser?.invisible === next.app.browser?.invisible &&
            prev.app.browser?.contentProtection === next.app.browser?.contentProtection
        )
    );
    return (
        prev.app.id === next.app.id &&
        prev.app.pos.x === next.app.pos.x &&
        prev.app.pos.y === next.app.pos.y &&
        prev.app.rotation === next.app.rotation &&
        prev.app.scale === next.app.scale &&
        (prev.app.browser ? browserSame : prev.app.App === next.app.App) &&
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
    const pyInvokeRef = useRef(pyInvoke)
    pyInvokeRef.current = pyInvoke

    const { settings, updateSetting } = useSettings();
    const [mounted, setMounted] = useState(false);
    const [searchQuery, setSearchQuery] = useState('');

    const [chatId, setChatId] = useGlobal<string | null>('chatId', { initialValue: null })
    const [agentId, setAgentId] = useGlobal<string | null>('agentId', { initialValue: null })
    const [showAgentsDialog, setShowAgentsDialog] = useGlobal<boolean>('showAgentsDialog', { initialValue: false })
    const [showToolsDialog, setShowToolsDialog] = useGlobal('showToolsDialog', { initialValue: false });
    const [showAgentViz, setShowAgentViz] = useDatabaseImpl<boolean>('showAgentViz', { initialValue: true })
    const [searchAgentsQuery, setSearchAgentsQuery] = useState('');
    const [dialog, setDialog] = useGlobal<string>("overlay-app-dialog", { initialValue: '' })
    const [model, setModel] = useDatabaseImpl<Model>("model", { initialValue: { name: null, id: null } });
    const [openWithY, setOpenWithY] = useState(false)
    const [showTaskDialog, setShowTaskDialog] = useGlobal('showTaskDialog', { initialValue: false })
    const [showMcpDialog, setShowMcpDialog] = useGlobal('showMcpDialog', { initialValue: false })
    const [showCredentialsDialog, setShowCredentialsDialog] = useGlobal('showCredentialsDialog', { initialValue: false })
    const [showLocalModelDialog, setShowLocalModelDialog] = useGlobal('showLocalModelDialog', { initialValue: false })
    const [showCustomEndpointDialog, setShowCustomEndpointDialog] = useGlobal('showCustomEndpointDialog', { initialValue: false })

    const [setupModel, setSetupModel] = useGlobal('setupModel', { initialValue: false })
    const [llamaCppOrMlxIsInstalled, setLlamaCppOrMlxIsInstalled] = useGlobal('llamaCppOrMlxIsInstalled', { initialValue: false });

    const [isInstalling, setIsInstalling] = useGlobal('isInstalling', { initialValue: false });
    const [appsState, setAppsState] = useGlobal<OverlayApp[]>("overlay-apps", { initialValue: [] });
    const [isLoaded, setIsLoaded] = useState(false);
    const [showCodeDialog, setShowCodeDialog] = useGlobal('showCodeDialog', { initialValue: false });

    const [codeLanguage] = useGlobal('codeLanguage', { initialValue: "text" });
    const [prevCode, setPrevCode] = useGlobal('prevCode', { initialValue: "" });
    const [code, setCode] = useGlobal('code', { initialValue: "" });
    const [codeId] = useGlobal('codeId', { initialValue: "" });
    const [isSaved, setIsSaved] = useState(false);

    const editorRef = useRef<Monaco.editor.IStandaloneCodeEditor | null>(null);
    const lastCodeUpdateRef = useRef<number>(0);
    const codeUpdateTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const codeIdRef = useRef(codeId);
    codeIdRef.current = codeId;

    const handleMount: OnMount = (editor) => {
        editorRef.current = editor;
    };

    const composerRef = useRef<HTMLTextAreaElement>(null);

    const allRef = useRef<Webview[] | null>(null)
    const contentProtectedWindowRef = useRef<TauriWindow | null>(null);
    const browserWindowRef = useRef<TauriWindow | null>(null);
    const mainWindowRef = useRef<TauriWindow | null>(null)
    const mainWebviewRef = useRef<Webview | null>(null)
    const monitorRef = useRef<Monitor | null>(null)

    useEffect(() => {
        (async () => {
            const r = await pyInvoke('check_backend')
            console.warn(r);
            setLlamaCppOrMlxIsInstalled(r.is_installed)
            setIsInstalling(r.is_installing)
        })()
    }, [])

    usePythonEvent('backend-installed', async (data) => {
        if (data.success) {
            setLlamaCppOrMlxIsInstalled(true);
            setIsInstalling(false);
        }
    });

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
                const serializeDefaults = (appsList: OverlayApp[]) => {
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
                        if (item.browser) {
                            return {
                                ...item,
                                App: createBrowserApp(item.browser.width, item.browser.height, item.browser.opacity, contentProtectedWindowRef, browserWindowRef, monitorRef, item.browser.url, item.browser.css, item.browser.invisible, item.browser.contentProtection)
                            };
                        }
                        if (item.todo) {
                            return {
                                ...item,
                                App: createTodoListApp(item.todo)
                            };
                        }
                        return null;
                    }).filter(Boolean) as OverlayApp[];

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
                const serialized = appsState.map(({ App, ...rest }) => rest);
                await pyInvoke("sqlite", {
                    db: "global",
                    table: "apps",
                    command: "execute",
                    sql: `INSERT OR REPLACE INTO apps (id, data) VALUES (?, ?)`,
                    params: ['1', JSON.stringify(serialized)]
                });
            } catch (err) {
                console.error("Error saving appsState to database:", err);
            }
        }, 500);

        return () => clearTimeout(timer);
    }, [appsState, isLoaded]);

    useEffect(() => {
        (async () => {

            if (!allRef.current) allRef.current = await getAllWebviews();
            if (!mainWindowRef.current) mainWindowRef.current = await getCurrentWindow();
            if (!mainWebviewRef.current) mainWebviewRef.current = await getCurrentWebview();
            if (!monitorRef.current) monitorRef.current = await currentMonitor();

            const all = allRef.current ? allRef.current : await getAllWebviews();
            const win = mainWindowRef.current ? mainWindowRef.current : await getCurrentWindow();
            const main = mainWebviewRef.current ? mainWebviewRef.current : await getCurrentWebview();
            const monitor = monitorRef.current ? monitorRef.current : await currentMonitor();


            if (monitor) {
                if (!contentProtectedWindowRef.current) {
                    contentProtectedWindowRef.current = new TauriWindow(
                        'webview-content-protected',
                        {
                            parent: win,
                            width: monitor.size.width,
                            height: monitor.size.height,
                            x: monitor.position.x,
                            y: monitor.position.y,
                            // alwaysOnTop: true,
                            decorations: false,
                            shadow: false,
                            resizable: false,
                            maximized: true,
                            transparent: true,
                            contentProtected: true,
                        }
                    )
                    await sleep(250);
                    await contentProtectedWindowRef.current.setIgnoreCursorEvents(true);
                }

                if (!browserWindowRef.current) {
                    browserWindowRef.current = new TauriWindow(
                        'webview-browser',
                        {
                            parent: win,
                            width: monitor.size.width,
                            height: monitor.size.height,
                            x: monitor.position.x,
                            y: monitor.position.y,
                            // alwaysOnTop: true,
                            decorations: false,
                            shadow: false,
                            resizable: false,
                            maximized: true,
                            transparent: true,
                        }
                    )
                    await sleep(250);
                    await browserWindowRef.current.setIgnoreCursorEvents(true);
                }
            }

            appsState.forEach(async (app) => {
                if (app.browser) {
                    const label = `webview-agent-${app.id}`
                    const existing = all.find(w => w.label === label);
                    if (!existing) {
                        const w = await createWebview(
                            label,
                            main,
                            {
                                url: app.browser.url ? normalizeUrl(app.browser.url) : 'about:blank',
                                width: 500,
                                height: 500,
                                x: -1000,
                                y: -1000,
                                transparent: true,
                            });
                        if (w) {
                            if (browserWindowRef.current && contentProtectedWindowRef.current) {
                                await sleep(250)
                                await w.reparent(app.browser.contentProtection ? contentProtectedWindowRef.current : browserWindowRef.current)
                                window.dispatchEvent(new CustomEvent('new-webview-created', { detail: { id: app.id } }));
                            }
                        }
                    }
                }
            })
        })()
    }, [appsState])

    usePythonEvent('create_browser', async (data) => {
        // await AsyncLock.run(async () => {
        const monitor = await currentMonitor();
        if (data.label && data.url && data.storage && monitor && mainWebviewRef.current) {
            try {
                await createWebview(
                    data.label,
                    mainWebviewRef.current,
                    {
                        url: data.url,
                        width: monitor.size.width,
                        height: monitor.size.height,
                        x: -monitor.size.width,
                        y: -monitor.size.height,
                        transparent: true,
                        storageName: data.storage,
                    });
                await invoke('set_webview_muted', { label: data.label, muted: true })
            } catch (e) {
                console.error(e)
            }
        }
        // })
    });

    usePythonEvent('delete_browser', async (data) => {
        if (data.label) {
            const webview = await Webview.getByLabel(data.label)
            if (webview) {
                console.warn("Browser deleted", webview);
                await webview.close()
            }
        }
    })

    usePythonEvent('eval', async (data) => {
        if (data.label !== 'main') {
            await invoke('eval_in_webview', {
                label: data.label,
                script: data.script,
            });
        }
    });

    const [isEditing, setIsEditing] = useGlobal('overlay-editing', { initialValue: false });
    const [, setIsContextMenuOpen] = useGlobal('overlay-context-menu-open', { initialValue: false });

    const isEditingRef = useRef(isEditing);
    isEditingRef.current = isEditing;

    const [isCreateTask, setIsCreateTask] = useGlobal('overlay-create-task', { initialValue: false });
    const [selectedAppId, setSelectedAppId] = useGlobal('overlay-selected-app-id', { initialValue: '' });
    const [animateExit, setAnimateExit] = useState(true);
    const [selectedAgent, setSelectedAgent] = useDatabaseImpl<IAgent>("selected-agent", { initialValue: { name: null, id: null } });
    const [taskInterval, setTaskInterval] = useDatabaseImpl<ScheduleInterval>("taskInterval", { initialValue: 'once' });

    // State for the "Add Source" dialog (HTML / MDX / To-Do code editor)
    const [addSourceContent, setAddSourceContent] = useState('');


    const [addSourceType, setAddSourceType] = useGlobal<string | null>('add-source-type', { initialValue: null });
    const [editingAppId, setEditingAppId] = useGlobal<string | null>('overlay-editing-app-id', { initialValue: null });
    const [editingBrowserId, setEditingBrowserId] = useGlobal<string | null>('browser-editing-app-id', { initialValue: null });

    // State for the "Add Browser" dialog
    const [addBrowserOpen, setAddBrowserOpen] = useGlobal<boolean>('add-browser-open', { initialValue: false });
    const [browserWidth, setBrowserWidth] = useState('500');
    const [browserHeight, setBrowserHeight] = useState('500');
    const [browserOpacity, setBrowserOpacity] = useState('1');
    const [browserContentProtection, setBrowserContentProtection] = useState(false);
    const [browserInvisible, setBrowserInvisible] = useState(false);
    const [browserUrl, setBrowserUrl] = useState('');
    const [browserCss, setBrowserCss] = useState('');



    // Ref to keep handleMenuAction stable and avoid re-renders
    const appsStateRef = useRef(appsState);
    useEffect(() => {
        appsStateRef.current = appsState;
    }, [appsState]);

    const duplicateApp = useCallback((id: string) => {
        const originalApp = appsStateRef.current.find((a: OverlayApp) => a.id === id);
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

        setAppsState((prev: OverlayApp[]) => [...prev, duplicatedApp]);
        setSelectedAppId(newId);
    }, [setAppsState, setSelectedAppId]);

    const closeDialog = () => {
        setAddSourceType(null);
        setAddSourceContent('');
        setEditingAppId(null);
    };

    const setIgnoreCursorEvents = async (ignore: boolean, App?: OverlayApp) => {
        // contentProtectedWindow: pass through only when cursor is over a browser app with contentProtection=true
        await contentProtectedWindowRef.current?.setIgnoreCursorEvents(ignore || isEditingRef.current || !App?.browser?.contentProtection || !!App?.browser?.invisible);
        // browserWindow: pass through only when cursor is over a browser app with contentProtection=false/unset
        // If App has no .browser (e.g. TimerApp), !App?.browser is true → keep ignoring so main window gets the click
        await browserWindowRef.current?.setIgnoreCursorEvents(ignore || isEditingRef.current || !App?.browser || !!App?.browser?.contentProtection || !!App?.browser?.invisible);
        await mainWindowRef.current?.setIgnoreCursorEvents(ignore || !!App?.browser?.invisible);
    }

    useEffect(() => {
        if (!isTauri) return;

        const win = mainWindowRef.current ? mainWindowRef.current : getCurrentWindow();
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
            setIgnoreCursorEvents(false).catch(err => console.error(err));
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
                    let App;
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
                                const appId = el.getAttribute('data-app-id');
                                App = appsStateRef.current.find((a: OverlayApp) => a.id === appId);
                                overRegion = true;
                                break;
                            }
                        }
                    }

                    const nextIgnore = !overRegion;
                    if (active && lastIgnore !== nextIgnore) {
                        lastIgnore = nextIgnore;
                        await setIgnoreCursorEvents(nextIgnore, App);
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
    const handleAppUpdate = useCallback((id: string, patch: Partial<OverlayApp>) => {
        setAppsState((prev: OverlayApp[]) =>
            prev.map(a => a.id === id ? { ...a, ...patch } : a)
        );
    }, [setAppsState]);

    const handleMenuAction = useCallback((id: string, action: string) => {
        switch (action) {
            case 'edit': {
                const item = appsStateRef.current.find((a: OverlayApp) => a.id === id);
                if (!item) break;
                if (item.html) {
                    setAddSourceContent(item.html);
                    setAddSourceType('html');
                    setEditingAppId(id);
                }
                if (item.browser) {
                    setBrowserWidth(String(item.browser.width));
                    setBrowserHeight(String(item.browser.height));
                    setBrowserOpacity(String(item.browser.opacity));
                    setBrowserContentProtection(!!item.browser.contentProtection);
                    setBrowserInvisible(!!item.browser.invisible);
                    setBrowserUrl(item.browser.url ?? '');
                    setBrowserCss(item.browser.css ?? '');
                    setEditingBrowserId(id);
                    setAddBrowserOpen(true);
                }
                if (item.todo) {
                    setAddSourceContent(typeof item.todo === 'string' ? item.todo : '');
                    setAddSourceType('todo');
                    setEditingAppId(id);
                }
                break;
            }
            case 'toggle-content-protection':
                setAppsState((prev: OverlayApp[]) =>
                    prev.map(a => a.id === id && a.browser ? {
                        ...a,
                        App: createBrowserApp(
                            a.browser.width,
                            a.browser.height,
                            a.browser.opacity,
                            contentProtectedWindowRef,
                            browserWindowRef,
                            monitorRef,
                            a.browser.url,
                            a.browser.css,
                            a.browser.invisible,
                            !a.browser.contentProtection
                        ),
                        browser: { ...a.browser, contentProtection: !a.browser.contentProtection }
                    } : a)
                );
                break;
            case 'toggle-invisible':
                setAppsState((prev: OverlayApp[]) =>
                    prev.map(a => a.id === id && a.browser ? {
                        ...a,
                        App: createBrowserApp(
                            a.browser.width,
                            a.browser.height,
                            a.browser.opacity,
                            contentProtectedWindowRef,
                            browserWindowRef,
                            monitorRef,
                            a.browser.url,
                            a.browser.css,
                            !a.browser.invisible,
                            a.browser.contentProtection
                        ),
                        browser: { ...a.browser, invisible: !a.browser.invisible }
                    } : a)
                );
                break;
            case 'bring-to-front':
                setAppsState((prev: OverlayApp[]) => {
                    const item = prev.find(a => a.id === id);
                    if (!item) return prev;
                    return [...prev.filter(a => a.id !== id), item];
                });
                break;
            case 'send-to-back':
                setAppsState((prev: OverlayApp[]) => {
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
            case 'delete': {
                const appToDelete = appsStateRef.current.find(a => a.id === id);
                if (appToDelete && appToDelete.browser) {
                    const label = `webview-agent-${id}`;
                    Webview.getByLabel(label).then(w => {
                        if (w) {
                            w.close().catch(err => console.error("Error closing webview:", err));
                            setTimeout(() => {
                                pyInvoke("delete_browser_data", { label }).catch(err => console.error("Error delete browser data:", err));
                            }, 1000)
                        }
                    }).catch(err => console.error("Error getting webview by label:", err));
                }
                setAppsState((prev: OverlayApp[]) => prev.filter(a => a.id !== id));
                if (selectedAppId === id) {
                    setSelectedAppId('');
                }
                break;
            }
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

    const updateCdpPorts = async () => {
        try {
            allRef.current = await getAllWebviews();
            const cdp_ports = await invoke('get_cdp_ports');
            if (pyInvokeRef.current) {
                await pyInvokeRef.current("update_cdp_ports", {
                    cdp_ports
                })
            }
        } catch (e) {
            console.error(e)
        }
    }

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
        const onOpenChat = (e: Event) => {
            const data = (e as CustomEvent).detail;
            setChatId(data?.chatId);
            setIsEditing(true);
            setOpenWithY(true);
        };
        const onOpenAgent = (e: Event) => {
            const data = (e as CustomEvent).detail;
            setAgentId(data?.agentId);
            setIsEditing(true);
            setOpenWithY(true);
        };

        const checkFullscreen = async () => {
            await contentProtectedWindowRef.current?.setFullscreen(false);
            await browserWindowRef.current?.setFullscreen(false);
            await contentProtectedWindowRef.current?.unmaximize();
            await browserWindowRef.current?.unmaximize();
        };

        window.addEventListener('update_cdp_ports', updateCdpPorts);
        window.addEventListener('fullscreen_changed', checkFullscreen);
        window.addEventListener('keydown', handleKeyDown);
        window.addEventListener('openChat', onOpenChat);
        window.addEventListener('openAgent', onOpenAgent);
        return () => {
            window.removeEventListener('update_cdp_ports', updateCdpPorts);
            window.removeEventListener('fullscreen_changed', checkFullscreen);
            window.removeEventListener('keydown', handleKeyDown);
            window.removeEventListener('openChat', onOpenChat);
            window.removeEventListener('openAgent', onOpenAgent);
        }
    }, [mounted, isEditing, selectedAppId, handleMenuAction, duplicateApp, dialog]);


    useEffect(() => {
        const handler = (e: MouseEvent) => {
            e.preventDefault()
            e.stopPropagation()
        };
        window.addEventListener("click", handler);
        return () => window.removeEventListener("click", handler);
    }, []);

    useEffect(() => {
        const onCodeUpdate = (e: Event) => {
            const data = (e as CustomEvent).detail;
            const editor = editorRef.current;
            if (data.codeId === codeIdRef.current && data.code && editor) {
                const now = Date.now();
                const elapsed = now - lastCodeUpdateRef.current;

                const applyUpdate = () => {
                    lastCodeUpdateRef.current = Date.now();
                    setCode(data.code);
                    setPrevCode(data.code);
                    const lineCount = editor.getModel()?.getLineCount() ?? 0;
                    editor.revealLine(lineCount, 1);
                };

                if (elapsed >= 1000) {
                    if (codeUpdateTimerRef.current) {
                        clearTimeout(codeUpdateTimerRef.current);
                        codeUpdateTimerRef.current = null;
                    }
                    applyUpdate();
                } else {
                    if (codeUpdateTimerRef.current) {
                        clearTimeout(codeUpdateTimerRef.current);
                    }
                    codeUpdateTimerRef.current = setTimeout(applyUpdate, 1000 - elapsed);
                }
            }
        };
        document.addEventListener('code-block-update', onCodeUpdate);
        return () => {
            document.removeEventListener('code-block-update', onCodeUpdate);
            if (codeUpdateTimerRef.current) {
                clearTimeout(codeUpdateTimerRef.current);
                codeUpdateTimerRef.current = null;
            }
        };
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

    const startTask = async () => {
        await pyInvoke<{ data?: Record<string, unknown> }>('start');
    }

    function base64ToUint8Array(base64: string): Uint8Array {
        const clean = base64.includes(',') ? base64.split(',')[1] : base64;

        if (typeof (Uint8Array as any).fromBase64 === 'function') {
            return (Uint8Array as any).fromBase64(clean);
        }

        const binary = atob(clean);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        return bytes;
    }

    useEffect(() => {
        (async () => {
            if (!(window as any).__startup__) {
                (window as any).__startup__ = true
                await checkModel()
                await startTask()
                toast("ClawTaskbar Ready")
                const options = {
                    icon: base64ToUint8Array("AAABAAEAICAAAAEAIACoEAAAFgAAACgAAAAgAAAAQAAAAAEAIAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8CAgL/AQEB/wEBAf8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8CAgL/AgIC/wAAAP8AAAD/AAAA/wICAv8DAwP/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AQEB/wMDA/8DAwP/Li4u/yEhIf8BAQH/AAAA/wEBAf8BAQH/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wICAv8AAAD/kpKS/6urq/9dXV3/v7+//+Pj4//W1tb/eXl5/wAAAP8CAgL/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8CAgL/AAAA/zc3N//+/v7//////9bW1v96enr/enp6/7W1tf/t7e3/HR0d/wAAAP8CAgL/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wQEBP8AAAD/j4+P///////4+Pj//v7+///////k5OT/uLi4//7+/v+jo6P/AAAA/wUFBf8BAQH/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AgIC/wAAAP+6urr/vLy8//v7+//9/f3//Pz8///////+/v7//////3t7e/8AAAD/AgIC/wEBAf8EBAT/AgIC/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8CAgL/AAAA/8PDw/+EhIT/4+Pj///////+/v7//f39//////+Kior/iIiI/25ubv8pKSn/AwMD/wAAAP8AAAD/AwMD/wICAv8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wQEBP8AAAD/oKCg/4yMjP+bm5v///////r6+v//////yMjI/4CAgP///////f39//f39//b29v/jY2N/x8fH/8AAAD/AgIC/wMDA/8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AgIC/wAAAP8xMTH/2NjY/0JCQv/Hx8f//f39///////Q0ND/lJSU///////4+Pj/2dnZ/7q6uv/Z2dn//////6qqqv8WFhb/AAAA/wMDA/8CAgL/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AgIC/wAAAP+IiIj/09PT/6qqqv/g4OD//////7a2tv+Kior///////v7+///////8PDw/6enp/91dXX/0dHR//7+/v9ra2v/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AgIC/wAAAP8YGBj/fX19/5ycnP+jo6P/cXFx/+/v7////////v7+//7+/v/+/v7//////+jo6P9oaGj/a2tr//r6+v+7u7v/Hh4e/wAAAP8CAgL/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8BAQH/AAAA/xYWFv/g4OD/z8/P/6qqqv/u7u7///////7+/v/////////////////8/Pz//f39//////+cnJz/mZmZ//////9hYWH/AAAA/wYGBv8CAgL/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wICAv8AAAD/Ly8v///////8/Pz///////39/f/+/v7//////////////////v7+///////m5ub/5+fn////////////1NTU/2lpaf9dXV3/AAAA/wICAv8CAgL/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AQEB/wAAAP8JCQn/39/f/8DAwP/w8PD///////////////////////////////////////r6+v+dnZ3/xMTE//b29v9nZ2f/z8/P//////+urq7/FBQU/wAAAP8DAwP/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/BAQE/wAAAP+AgID/zs7O/4+Pj///////+/v7///////////////////////+/v7///////n5+f8uLi7/SEhI/9HR0f//////9vb2///////f39//Li4u/wAAAP8DAwP/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8BAQH/AAAA/wcHB//a2tr/cHBw/6urq///////+vr6//////////////////z8/P//////ubm5/21tbf+MjIz///////z8/P///////Pz8///////r6+v/LS0t/wAAAP8CAgL/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8DAwP/AAAA/0VFRf/u7u7/Li4u/8zMzP//////+vr6//7+/v///////v7+///////BwcH/6Ojo/4CAgP/e3t7/aWlp/5KSkv/q6ur////////////a2tr/ExMT/wAAAP8BAQH/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8EBAT/AAAA/4ODg//MzMz/FxcX/9TU1P///////f39//z8/P/8/Pz///////j4+P//////gYGB/6CgoP++vr7/nJyc/21tbf+ioqL//f39//////+ZmZn/AAAA/wMDA/8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8DAwP/AAAA/62trf/BwcH/DAwM/319ff/t7e3///////39/f/+/v7//f39///////x8fH/MjIy/woKCv9MTEz/4uLi/7i4uP+Wlpb//f39//7+/v8xMTH/AAAA/wICAv8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wEBAf8CAgL/AAAA/66urv/p6en/eHh4/0RERP9iYmL/u7u7///////9/f3//v7+///////w8PD/KSkp/wAAAP8cHBz/cXFx/93d3f+/v7///////4SEhP8AAAD/BAQE/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wICAv8AAAD/ICAg/93d3f+enp7/+/v7/8LCwv83Nzf/6urq///////+/v7/+vr6//////9paWn/AAAA/wUFBf8AAAD/i4uL/9jY2P//////t7e3/wAAAP8CAgL/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wQEBP8AAAD/mZmZ/3Fxcf+SkpL//////6ioqP9tbW3///////z8/P/8/Pz//////7Kysv8zMzP/BwcH/woKCv8AAAD/TExM///////Dw8P/AAAA/wEBAf8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AQEB/wAAAP8UFBT/1NTU/0NDQ//Jycn//////46Ojv+dnZ3///////39/f///////f39//////9GRkb/AAAA/wkJCf8AAAD/0dHR/6ampv8AAAD/AwMD/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AwMD/wAAAP9GRkb/19fX/zo6Ov/Q0ND//////6ioqP/ExMT///////7+/v/6+vr//////7S0tP9TU1P/CgoK/wAAAP98fHz/QkJC/wAAAP8CAgL/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/BAQE/wAAAP9YWFj/1dXV/1FRUf+rq6v//////+zs7P/39/f//f39//7+/v/+/v7//Pz8//////9WVlb/AAAA/wQEBP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/BAQE/wAAAP89PT3/0dHR/4qKiv9ra2v/1NTU///////+/v7////////////9/f3//Pz8//f39/+fn5//XV1d/ysrK/8AAAD/AQEB/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AwMD/wAAAP8RERH/nZ2d/7+/v/+UlJT/mZmZ/7W1tf/Z2dn/6+vr//T09P/+/v7//v7+///////q6ur/QEBA/wAAAP8CAgL/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AgIC/wMDA/8AAAD/KCgo/4ODg/+rq6v/ubm5/8PDw//W1tb/6Ojo/+/v7//ExMT/YmJi/wsLC/8AAAD/AQEB/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AQEB/wMDA/8AAAD/AAAA/wEBAf8dHR3/OTk5/0FBQf81NTX/FhYW/wAAAP8AAAD/AQEB/wICAv8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wICAv8EBAT/AgIC/wAAAP8AAAD/AAAA/wAAAP8AAAD/AgIC/wQEBP8BAQH/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AQEB/wICAv8DAwP/AwMD/wEBAf8AAAD/AAAA/wAAAP8AAAD/AAAA/wAAAP8AAAD/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA="),
                    action: (event: any) => {
                        switch (event.type) {
                            case 'Click':
                                setIsEditing(true);
                                break;
                        }
                    },
                };

                const tray = await TrayIcon.new(options);
            }

            if (!(await isRegistered("CmdOrCtrl+Shift+I"))) {
                await register([
                    "CmdOrCtrl+Shift+I",
                    "CmdOrCtrl+Alt+Shift+I"
                ], async () => {

                })
            }
        }
        )()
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
                            setChatId(null);
                            setAgentId(null);
                            setIsCreateTask(false);
                            setShowTaskDialog(false);
                            setIsCreateTask(false);
                            setShowMcpDialog(false);
                            setShowCredentialsDialog(false);
                            setShowCustomEndpointDialog(false);
                            setShowLocalModelDialog(false);
                            setShowAgentsDialog(false);
                            setShowToolsDialog(false);
                        })
                    }



                    if (!(await isRegistered("CmdOrCtrl+Shift+T"))) {
                        await register("CmdOrCtrl+Shift+T", async () => {

                            setAnimateExit(true);
                            setIsCreateTask(true);
                            setOpenWithY(false);
                            setIsEditing(false);
                            setDialog('')
                            setAgentId(null);
                            setChatId(null);
                            setShowTaskDialog(false);
                            setShowMcpDialog(false);
                            setShowCredentialsDialog(false);
                            setShowCustomEndpointDialog(false);
                            setShowLocalModelDialog(false);
                            setShowToolsDialog(false);
                        })
                    }
                    if (!(await isRegistered("CmdOrCtrl+Shift+H"))) {
                        await register("CmdOrCtrl+Shift+H", async () => {
                            setOpenWithY(true);
                            setIsEditing(true);
                            setDialog('')
                            setAgentId(null);
                            setChatId(null);
                            setShowTaskDialog(true);
                            setIsCreateTask(false);
                            setShowMcpDialog(false);
                            setShowCredentialsDialog(false);
                            setShowCustomEndpointDialog(false);
                            setShowLocalModelDialog(false);
                            setShowToolsDialog(false);
                            setShowAgentsDialog(false);
                        })
                    }
                    if (!(await isRegistered("CmdOrCtrl+Shift+G"))) {
                        await register("CmdOrCtrl+Shift+G", async () => {
                            setOpenWithY(true);
                            setIsEditing(true);
                            setDialog('')
                            setAgentId(null);
                            setChatId(null);
                            setShowTaskDialog(false);
                            setIsCreateTask(false);
                            setShowMcpDialog(false);
                            setShowCredentialsDialog(false);
                            setShowCustomEndpointDialog(false);
                            setShowLocalModelDialog(false);
                            setShowToolsDialog(false);
                            setShowAgentsDialog(true);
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
                            setAgentId(null);
                            setChatId(null);
                            setIsEditing(false);
                            setShowTaskDialog(false);
                            setIsCreateTask(false);
                            setShowMcpDialog(false);
                            setShowCredentialsDialog(false);
                            setShowCustomEndpointDialog(false);
                            setShowLocalModelDialog(false);
                            setShowAgentsDialog(false);
                            setShowToolsDialog(false);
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
                    if (await isRegistered("CmdOrCtrl+Shift+H")) {
                        await unregister("CmdOrCtrl+Shift+H");
                    }
                    if (await isRegistered("CmdOrCtrl+Shift+G")) {
                        await unregister("CmdOrCtrl+Shift+G");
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
            const blockContextMenu = (e: MouseEvent) => {
                const target = e.target as HTMLElement;
                const isEditable =
                    target instanceof HTMLInputElement ||
                    target instanceof HTMLTextAreaElement ||
                    !!target.closest('[contenteditable]');   // catches nested contenteditable too
                if (!isEditable) e.preventDefault();
            };

            document.addEventListener('contextmenu', blockContextMenu);
            return () => {
                document.removeEventListener('contextmenu', blockContextMenu);
            }
        }
    }, [mounted])

    useEffect(() => {
        if (openWithY && !showTaskDialog && !showAgentsDialog && (chatId === null && agentId === null)) {
            setIsEditing(false);
            setOpenWithY(false);
        }
    }, [openWithY, showTaskDialog, showAgentsDialog, chatId, agentId])


    const selectedApp = appsState.find((app: OverlayApp) => app.id === selectedAppId);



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
                <TaskBarAgent />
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
                                <div onClick={() => { setChatId(null); setAgentId(null); }} className='absolute w-full h-full bg-transparent' />
                                <div className='w-[90vw] h-[90vh] bg-card border border-[hsl(var(--chat-border))] absolute overflow-hidden'>
                                    <div onClick={() => { setChatId(null); setAgentId(null); }} className="absolute right-5 top-5 cursor-pointer z-10">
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
                    <AnimatePresence>
                        {(isEditing) && typeof agentId === "string" && <div className='absolute top-0 left-0 bg-black/25 w-full h-full' style={{ zIndex: 99999999999999 }}>
                            <div className='w-full h-full flex items-center justify-center'>
                                <div onClick={() => { setAgentId(null); setChatId(null); }} className='absolute w-full h-full bg-transparent' />
                                <div className='w-[90vw] h-[90vh] bg-card border border-[hsl(var(--chat-border))] absolute overflow-hidden p-6'>
                                    <div onClick={() => { setAgentId(null); setChatId(null); }} className="absolute right-5 top-5 cursor-pointer z-10">
                                        <X />
                                    </div>
                                    <AgentDialog
                                        id={agentId}
                                        open={true}
                                    />
                                </div>
                            </div>
                        </div>}
                    </AnimatePresence>
                    <ContextMenu onOpenChange={setIsContextMenuOpen}>
                        <ContextMenuTrigger disabled={!isEditing}>
                            <div style={{ position: 'absolute', inset: 0 }}>
                                {appsState.map((app: OverlayApp) => (
                                    <OverlayAppIdContext.Provider key={app.id} value={app.id}>
                                        <OverlayAppItem
                                            contentProtectedWindowRef={contentProtectedWindowRef}
                                            browserWindowRef={browserWindowRef}
                                            monitorRef={monitorRef}
                                            app={app}
                                            isEditing={isEditing && dialog === ''}
                                            isSelected={app.id === selectedAppId && (
                                                !showCredentialsDialog &&
                                                !showTaskDialog &&
                                                !showCustomEndpointDialog &&
                                                !showLocalModelDialog &&
                                                !showCredentialsDialog &&
                                                chatId === null &&
                                                agentId === null
                                            )}
                                            onSelect={() => {
                                                if (dialog == '') setSelectedAppId(app.id)
                                            }}
                                            onUpdate={handleAppUpdate}
                                        />
                                    </OverlayAppIdContext.Provider>
                                ))}
                            </div>
                        </ContextMenuTrigger>

                        <ContextMenuContent className="w-48 bg-zinc-950/95 border border-zinc-800 text-zinc-300 font-sans backdrop-blur-md">
                            {selectedApp ? (
                                <>
                                    {(selectedApp.browser) && (
                                        <>
                                            <ContextMenuItem
                                                className="cursor-pointer focus:bg-zinc-850 focus:text-white flex items-center gap-2"
                                                onSelect={() => navigator.clipboard.writeText(`webview-agent-${selectedAppId}`)}
                                            >
                                                Copy Browser ID <Copy size={14} />
                                            </ContextMenuItem>
                                        </>
                                    )}
                                    {(selectedApp.html || selectedApp.browser || selectedApp.todo) && (
                                        <>
                                            <ContextMenuItem
                                                className="cursor-pointer focus:bg-zinc-850 focus:text-white"
                                                onSelect={() => handleMenuAction(selectedAppId, 'edit')}
                                            >
                                                {selectedApp.browser ? 'Edit Browser' : selectedApp.todo ? 'Edit To-Do List' : 'Edit Source'}
                                            </ContextMenuItem>
                                            {selectedApp.browser && (
                                                <>
                                                    <ContextMenuItem
                                                        className="cursor-pointer focus:bg-zinc-850 focus:text-white flex items-center justify-between"
                                                        onSelect={() => handleMenuAction(selectedAppId, 'toggle-content-protection')}
                                                    >
                                                        <span>Content Protection</span>
                                                        <span className="text-xs text-muted-foreground font-medium">
                                                            {selectedApp.browser.contentProtection ? 'ON' : 'OFF'}
                                                        </span>
                                                    </ContextMenuItem>
                                                    <ContextMenuItem
                                                        className="cursor-pointer focus:bg-zinc-850 focus:text-white flex items-center justify-between"
                                                        onSelect={() => handleMenuAction(selectedAppId, 'toggle-invisible')}
                                                    >
                                                        <span>Invisible</span>
                                                        <span className="text-xs text-muted-foreground font-medium">
                                                            {selectedApp.browser.invisible ? 'ON' : 'OFF'}
                                                        </span>
                                                    </ContextMenuItem>
                                                    <ContextMenuItem
                                                        className="cursor-pointer focus:bg-zinc-850 focus:text-white flex items-center justify-between"
                                                        onSelect={async () => {
                                                            await invoke('set_webview_muted', { label: `webview-agent-${selectedAppId}`, muted: true })
                                                        }}
                                                    >
                                                        <span>Mute</span>
                                                        <Volume2 size={14} />
                                                    </ContextMenuItem>
                                                    <ContextMenuItem
                                                        className="cursor-pointer focus:bg-zinc-850 focus:text-white flex items-center justify-between"
                                                        onSelect={async () => {
                                                            await invoke('set_webview_muted', { label: `webview-agent-${selectedAppId}`, muted: false })
                                                        }}
                                                    >
                                                        <span>Unmute</span>
                                                        <VolumeX size={14} />
                                                    </ContextMenuItem>
                                                </>
                                            )}
                                            {(selectedApp.dialogEvent && selectedApp.dialogLabel) && <ContextMenuSeparator className="bg-zinc-800" />}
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
                                    {selectedApp.browser && (
                                        <ContextMenuItem
                                            className="cursor-pointer focus:bg-zinc-850 focus:text-white"
                                            onSelect={() => handleMenuAction(selectedAppId, 'bring-to-front')}
                                        >
                                            Bring to Front
                                        </ContextMenuItem>
                                    )}
                                    {!selectedApp.browser && (
                                        <ContextMenuItem
                                            className="cursor-pointer focus:bg-zinc-850 focus:text-white"
                                            onSelect={() => handleMenuAction(selectedAppId, 'send-to-back')}
                                        >
                                            Send to Back
                                        </ContextMenuItem>
                                    )}
                                    <ContextMenuSeparator className="bg-zinc-800" />
                                    <ContextMenuItem
                                        className="cursor-pointer focus:bg-zinc-850 focus:text-white"
                                        onSelect={() => handleMenuAction(selectedAppId, 'center')}
                                    >
                                        Center Source
                                    </ContextMenuItem>
                                    {!selectedApp.browser && (
                                        <ContextMenuItem
                                            className="cursor-pointer focus:bg-zinc-850 focus:text-white"
                                            onSelect={() => handleMenuAction(selectedAppId, 'reset-scale')}
                                        >
                                            Reset Scale
                                        </ContextMenuItem>
                                    )}
                                    {!selectedApp.browser && (
                                        <ContextMenuItem
                                            className="cursor-pointer focus:bg-zinc-850 focus:text-white"
                                            onSelect={() => handleMenuAction(selectedAppId, 'reset-rotation')}
                                        >
                                            Reset Rotation
                                        </ContextMenuItem>
                                    )}
                                    {!selectedApp.browser && (<ContextMenuItem
                                        className="cursor-pointer focus:bg-zinc-850 focus:text-white"
                                        onSelect={() => handleMenuAction(selectedAppId, 'reset-transform')}
                                    >
                                        Reset Transform
                                    </ContextMenuItem>)}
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
                        onPointerDown={async () => {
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
                            {
                                content: <div> Add Browser </div>,
                                shortcut: <Globe className='w-4 h-4' />,
                                children: null,
                                separator: false,
                                trigger: () => {
                                    setBrowserWidth('500');
                                    setBrowserHeight('500');
                                    setBrowserOpacity('1');
                                    setBrowserContentProtection(false);
                                    setBrowserInvisible(false);
                                    setBrowserUrl('');
                                    setBrowserCss('');
                                    setAddBrowserOpen(true);
                                }
                            },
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
                            ...AppRegistry.map((app) => {
                                return {
                                    content: <div> Add {app.name} </div>,
                                    shortcut: app.Icon,
                                    children: null,
                                    separator: false,
                                    trigger: () => {
                                        setAppsState((appsState: OverlayApp[]) => [...appsState, {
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
                                content: <div> Add ToDo List </div>,
                                shortcut: <ListTodo className='w-4 h-4' />,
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
                            {
                                content: <div> Pixel Art AgentViz </div>,
                                shortcut: showAgentViz ? <div>ON</div> : <div>OFF</div>,
                                children: null,
                                separator: false,
                                trigger: () => {
                                    setShowAgentViz(!showAgentViz)
                                }
                            },
                            {
                                content: <div> Agents </div>,
                                shortcut: <Drama size={16} />,
                                children: null,
                                separator: false,
                                trigger: () => {
                                    setShowAgentsDialog(true);
                                }
                            },
                            {
                                content: <div> Tools </div>,
                                shortcut: <Wrench size={16} />,
                                children: null,
                                separator: false,
                                trigger: () => {
                                    setShowToolsDialog(true);
                                }
                            },
                            ...(typeof window !== 'undefined' && !!(window as any).__TAURI__ && !llamaCppOrMlxIsInstalled) ? [{
                                content: <div> Local Models </div>,
                                shortcut: isInstalling ? <Spinner /> : <div>Install</div>,
                                children: null,
                                separator: false,
                                trigger: async () => {
                                    if (!isInstalling) {
                                        setIsInstalling(true);
                                        await pyInvoke('install_local_backend');
                                    }
                                }
                            }] : [],
                            ...(typeof window !== 'undefined' && !!(window as any).__TAURI__ && llamaCppOrMlxIsInstalled) ? [{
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
                                        openUrl(Repository || 'https://github.com/hafidzip/clawtaskbar')
                                    } else {
                                        window.open(Repository || 'https://github.com/hafidzip/clawtaskbar', '_blank')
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
                            <div
                                onClick={() => {
                                    if (llamaCppOrMlxIsInstalled) setShowLocalModelDialog(true)
                                }}
                                className={clsx(
                                    'group w-full text-left p-4 rounded-lg  transition-all duration-200',
                                    llamaCppOrMlxIsInstalled ? 'border border-[hsl(var(--chat-border))] hover:border-primary/50 hover:bg-primary/5' : 'bg-black/25'
                                )}>
                                <div className='flex items-start gap-4'>
                                    <div className={clsx(
                                        'mt-0.5 p-2 rounded-md',
                                        llamaCppOrMlxIsInstalled && 'bg-muted group-hover:bg-primary/10 transition-colors'
                                    )}>
                                        {/* CPU / local icon */}
                                        <svg className={
                                            clsx
                                                (
                                                    'w-5 h-5 transition-colors',
                                                    llamaCppOrMlxIsInstalled && 'text-muted-foreground group-hover:text-primary'
                                                )
                                        } fill='none' viewBox='0 0 24 24' stroke='currentColor' strokeWidth={1.5}>
                                            <path strokeLinecap='round' strokeLinejoin='round' d='M8.25 3v1.5M4.5 8.25H3m18 0h-1.5M4.5 12H3m18 0h-1.5m-15 3.75H3m18 0h-1.5M8.25 19.5V21M12 3v1.5m0 15V21m3.75-18v1.5m0 15V21m-9-1.5h10.5a2.25 2.25 0 0 0 2.25-2.25V6.75a2.25 2.25 0 0 0-2.25-2.25H6.75A2.25 2.25 0 0 0 4.5 6.75v10.5a2.25 2.25 0 0 0 2.25 2.25Zm.75-12h9v9h-9v-9Z' />
                                        </svg>
                                    </div>
                                    <div className='flex-1'>
                                        <div className='flex items-center justify-between'>
                                            <span className='text-sm font-medium'>Import Local Model</span>
                                            <span className={clsx(
                                                'text-xs px-2 py-0.5 rounded-full',
                                                llamaCppOrMlxIsInstalled ? 'text-muted-foreground bg-muted' : 'opacity-0 select-none'
                                            )}>Offline</span>
                                        </div>
                                        <div className='flex items-center gap-4'>
                                            <p className='text-xs text-muted-foreground mt-1 leading-relaxed'>
                                                Run models entirely on your device, no internet required. Supports <span className='text-foreground/70 font-medium'>.gguf</span> (llama.cpp) {(window as any).IS_MACOS && <>and <span className='text-foreground/70 font-medium'>.mlx</span> (Apple Silicon) formats.</>}
                                            </p>
                                            {!llamaCppOrMlxIsInstalled && <Button className='flex items-center gap-1' onClick={async (e) => {
                                                e.stopPropagation()
                                                setIsInstalling(true);
                                                await pyInvoke('install_local_backend');
                                            }} size={'sm'}>
                                                <span>{isInstalling ? 'Installing' : 'Install'}</span>  {isInstalling && <Spinner />}
                                            </Button>}
                                        </div>
                                    </div>

                                </div>
                            </div>
                            {/* API Credentials */}
                            <div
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
                            </div>
                            <div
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
                            </div>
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
            {
                <DialogUI open={showAgentsDialog} onOpenChange={setShowAgentsDialog}>
                    <DialogContent className="max-w-4xl h-[80vh] flex flex-col border-accent/20 bg-card p-0 overflow-hidden shadow-2xl">
                        <DialogHeader className="px-6">
                            <DialogTitle className="text-lg font-medium pt-10 text-foreground/90">
                                <div className="relative w-full border border-[hsl(var(--chat-border))] flex items-center gap-2 bg-[hsl(var(--float))] rounded-full px-4 shadow-sm focus-within:ring-1 focus-within:ring-accent/30 transition-all">
                                    <Search className="w-4 h-4 text-muted-foreground" />
                                    <input
                                        placeholder="Search agents..."
                                        className="bg-transparent border-none p-2 w-full h-10 focus-visible:ring-0 text-sm"
                                        value={searchAgentsQuery}
                                        onChange={(e) => setSearchAgentsQuery(e.target.value)}
                                        autoFocus
                                    />
                                </div>
                            </DialogTitle>
                        </DialogHeader>
                        <Agents workspace={'global'} isOpen={showAgentsDialog} setOpen={setShowAgentsDialog} query={searchAgentsQuery} />
                    </DialogContent>
                </DialogUI>
            }
            {
                <DialogUI open={showToolsDialog} onOpenChange={setShowToolsDialog}>
                    <DialogContent className="max-w-4xl h-[80vh] flex flex-col border-accent/20 bg-card p-0 overflow-hidden shadow-2xl">
                        <DialogHeader>
                            <DialogTitle className="hidden">
                                Tools
                            </DialogTitle>
                        </DialogHeader>
                        <Tools isOpen={showToolsDialog} />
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
                                            setAppsState((prev: OverlayApp[]) =>
                                                prev.map(a => a.id === editingAppId ? {
                                                    ...a,
                                                    App,
                                                    html: !isTodo ? finalContent : undefined,
                                                    todo: isTodo ? finalContent : undefined,
                                                    data: undefined,
                                                } : a)
                                            );
                                        } else {
                                            const newApp: OverlayApp = {
                                                id: uuidv4(),
                                                App,
                                                pos: { x: 0, y: 0 },
                                                rotation: 0,
                                                scale: 1,
                                                html: !isTodo ? finalContent : undefined,
                                                todo: isTodo ? finalContent : undefined,
                                            };
                                            setAppsState((prev: OverlayApp[]) => [...prev, newApp]);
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
            {isEditing && <DialogUI open={addBrowserOpen} onOpenChange={(open) => { if (!open) { setAddBrowserOpen(false); setEditingBrowserId(null); } }}>
                <DialogContent className="max-w-sm flex flex-col border-accent/20 bg-card p-0 overflow-hidden shadow-2xl">
                    <DialogHeader className="px-6 pt-5 pb-3 border-b border-[hsl(var(--chat-border))]">
                        <DialogTitle className="text-base font-semibold tracking-tight">{editingBrowserId ? 'Edit Browser' : 'Add Browser'}</DialogTitle>
                    </DialogHeader>
                    <div className="flex flex-col gap-4 p-6">
                        <div className="grid grid-cols-2 gap-3">
                            <div className="flex flex-col gap-1">
                                <label className="text-xs text-muted-foreground">Width (px)</label>
                                <input
                                    type="number" min={1}
                                    value={browserWidth}
                                    onChange={e => setBrowserWidth(e.target.value)}
                                    placeholder="500"
                                    className="rounded-md border border-[hsl(var(--chat-border))] bg-background px-3 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-primary/50"
                                />
                            </div>
                            <div className="flex flex-col gap-1">
                                <label className="text-xs text-muted-foreground">Height (px)</label>
                                <input
                                    type="number" min={1}
                                    value={browserHeight}
                                    onChange={e => setBrowserHeight(e.target.value)}
                                    placeholder="500"
                                    className="rounded-md border border-[hsl(var(--chat-border))] bg-background px-3 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-primary/50"
                                />
                            </div>
                        </div>

                        {/* URL */}
                        <div className="flex flex-col gap-1">
                            <label className="text-xs text-muted-foreground">URL</label>
                            <input
                                type="url"
                                value={browserUrl}
                                onChange={e => setBrowserUrl(e.target.value)}
                                placeholder="https://example.com"
                                className="rounded-md border border-[hsl(var(--chat-border))] bg-background px-3 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-primary/50 font-mono"
                            />
                        </div>

                        {/* Custom CSS */}
                        <div className="flex flex-col gap-1">
                            <label className="text-xs text-muted-foreground">Custom CSS</label>
                            <textarea
                                value={browserCss}
                                onChange={e => setBrowserCss(e.target.value)}
                                placeholder={`body { background: transparent; }\n* { font-family: sans-serif; }`}
                                rows={5}
                                className="rounded-md border border-[hsl(var(--chat-border))] bg-background px-3 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-primary/50 font-mono resize-y"
                                style={{ minHeight: 90 }}
                            />
                        </div>

                        <div className="flex flex-col gap-2.5 pt-2 border-t border-[hsl(var(--chat-border))]">
                            <div
                                onPointerDown={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    setBrowserContentProtection(!browserContentProtection);
                                }}
                                className="flex items-center justify-between cursor-pointer select-none"
                            >
                                <div className="flex items-center gap-2">
                                    <div className={clsx(
                                        "w-4 h-4 rounded border flex items-center justify-center transition-colors",
                                        browserContentProtection ? "bg-primary border-primary text-primary-foreground" : "border-[hsl(var(--chat-border))] bg-background"
                                    )}>
                                        {browserContentProtection && <Check className="w-3 h-3 stroke-[3]" />}
                                    </div>
                                    <span className="text-xs text-muted-foreground">Content Protection</span>
                                </div>
                                <div className="relative group flex items-center">
                                    <Info className="w-3.5 h-3.5 text-muted-foreground/60 hover:text-muted-foreground transition-colors cursor-help" />
                                    <div className="absolute right-0 bottom-full mb-1.5 hidden group-hover:block w-52 bg-zinc-900 border border-zinc-800 text-[11px] leading-relaxed text-zinc-300 p-2 rounded shadow-xl z-50 pointer-events-none font-sans">
                                        Prevents screen sharing, screenshots, and recording software from capturing this window to protect your privacy.
                                    </div>
                                </div>
                            </div>
                            <div
                                onPointerDown={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    setBrowserInvisible(!browserInvisible);
                                }}
                                className="flex items-center justify-between cursor-pointer select-none"
                            >
                                <div className="flex items-center gap-2">
                                    <div className={clsx(
                                        "w-4 h-4 rounded border flex items-center justify-center transition-colors",
                                        browserInvisible ? "bg-primary border-primary text-primary-foreground" : "border-[hsl(var(--chat-border))] bg-background"
                                    )}>
                                        {browserInvisible && <Check className="w-3 h-3 stroke-[3]" />}
                                    </div>
                                    <span className="text-xs text-muted-foreground">Invisible</span>
                                </div>
                                <div className="relative group flex items-center">
                                    <Info className="w-3.5 h-3.5 text-muted-foreground/60 hover:text-muted-foreground transition-colors cursor-help" />
                                    <div className="absolute right-0 bottom-full mb-1.5 hidden group-hover:block w-52 bg-zinc-900 border border-zinc-800 text-[11px] leading-relaxed text-zinc-300 p-2 rounded shadow-xl z-50 pointer-events-none font-sans">
                                        Hides this window completely when you are done editing so it stays out of your way.
                                    </div>
                                </div>
                            </div>
                        </div>

                        <div className="flex items-center justify-end gap-2 pt-1">
                            <Button variant="secondary" className="text-sm" onClick={() => { setAddBrowserOpen(false); setEditingBrowserId(null); }}>Cancel</Button>
                            <Button className="text-sm" onClick={() => {
                                const w = Math.max(Number(browserWidth) || 500, 1);
                                const h = Math.max(Number(browserHeight) || 500, 1);
                                const o = Math.min(Math.max(Number(browserOpacity) ?? 1, 0), 1);
                                const u = browserUrl.trim();
                                const c = browserCss.trim();
                                if (editingBrowserId) {
                                    setAppsState((prev: OverlayApp[]) =>
                                        prev.map(a => a.id === editingBrowserId ? {
                                            ...a,
                                            App: createBrowserApp(w, h, o, contentProtectedWindowRef, browserWindowRef, monitorRef, u, c, browserInvisible, browserContentProtection),
                                            browser: {
                                                width: w,
                                                height: h,
                                                opacity: o,
                                                contentProtection: browserContentProtection,
                                                invisible: browserInvisible,
                                                url: u,
                                                css: c,
                                            },
                                        } : a)
                                    );
                                    setEditingBrowserId(null);
                                } else {
                                    const newApp: OverlayApp = {
                                        id: uuidv4(),
                                        App: createBrowserApp(w, h, o, contentProtectedWindowRef, browserWindowRef, monitorRef, u, c, browserInvisible, browserContentProtection),
                                        pos: { x: 0, y: 0 },
                                        rotation: 0,
                                        scale: 1,
                                        browser: {
                                            width: w,
                                            height: h,
                                            opacity: o,
                                            contentProtection: browserContentProtection,
                                            invisible: browserInvisible,
                                            url: u,
                                            css: c,
                                        },
                                    };
                                    setAppsState((prev: OverlayApp[]) => [...prev, newApp]);
                                }
                                setAddBrowserOpen(false);
                            }}>{editingBrowserId ? 'Save Changes' : 'Add Browser'}</Button>
                        </div>
                    </div>
                </DialogContent>
            </DialogUI>
            }

            <Toaster
                theme="dark"
                position="bottom-right"
                style={{ '--toast-z-index': '2147483647' } as React.CSSProperties}
            />

            <DialogUI open={showCodeDialog} onOpenChange={setShowCodeDialog}>
                <DialogContent
                    onKeyDown={(e) => {
                        if (e.key.toLowerCase() === 's' && e.ctrlKey && editorRef.current && codeId.startsWith('editable')) {
                            const c = editorRef.current.getValue();
                            setPrevCode(c);
                            setIsSaved(true);
                            setTimeout(() => setIsSaved(false), 2000);
                            window.dispatchEvent(new CustomEvent('code-block-saved', {
                                detail: { codeId, code: c }
                            }));
                        }
                    }}
                    onEscapeKeyDown={(event) => {
                        event.preventDefault();
                    }}
                    className="max-w-[90vw] w-[90vw] h-[90vh] flex flex-col pb-4"
                >
                    <DialogHeader>
                        <DialogTitle></DialogTitle>
                    </DialogHeader>
                    <div className="p-4 w-full h-full overflow-auto rounded-lg flex flex-col">
                        {codeId.startsWith('editable') && (
                            <div className='absolute left-6 top-6 z-10'>
                                <div
                                    onClick={() => {
                                        if (!editorRef.current) return;
                                        const c = editorRef.current.getValue();
                                        setPrevCode(c);
                                        setIsSaved(true);
                                        setTimeout(() => setIsSaved(false), 2000);
                                        window.dispatchEvent(new CustomEvent('code-block-saved', {
                                            detail: { codeId, code: c }
                                        }));
                                    }}
                                    className='flex items-center gap-2 cursor-pointer pointer-events-auto select-none overflow-hidden'
                                >
                                    <AnimatePresence mode='wait' initial={false}>
                                        {isSaved ? (
                                            <motion.div
                                                key='saved'
                                                className='flex items-center gap-2'
                                                initial={{ opacity: 0, y: 6 }}
                                                animate={{ opacity: 1, y: 0 }}
                                                exit={{ opacity: 0, y: -6 }}
                                                transition={{ duration: 0.18 }}
                                            >
                                                <Check className='w-3.5 h-3.5 text-green-400' strokeWidth={2.5} />
                                                <span className='text-green-400 text-sm font-medium'>Saved</span>
                                            </motion.div>
                                        ) : (
                                            <motion.div
                                                key='unsaved'
                                                className='flex items-center gap-2 transition-all'
                                                initial={{ opacity: 0, y: 6 }}
                                                animate={{ opacity: prevCode === code ? 0 : 1, y: 0 }}
                                                exit={{ opacity: 0, y: -6 }}
                                                transition={{ duration: 0.18 }}
                                            >
                                                <div className='w-3 h-3 rounded-full bg-accent' />
                                                <span className='text-gray-500 dark:text-gray-400 text-sm'>Unsaved</span>
                                            </motion.div>
                                        )}
                                    </AnimatePresence>
                                </div>
                            </div>
                        )}
                        <Editor
                            onChange={(v) => {
                                if (codeId.startsWith('editable')) setCode(v || "");
                            }}
                            onMount={handleMount}
                            className="w-full flex-1 font-mono border pt-2"
                            theme="vs-dark"
                            language={codeLanguage}
                            options={{
                                scrollBeyondLastLine: false,
                                mouseWheelZoom: true,
                                wordWrap: 'on',
                            }}
                            value={prevCode}
                        />
                    </div>
                </DialogContent>
            </DialogUI>

        </div>
    )
}
