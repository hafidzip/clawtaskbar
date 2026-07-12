import React, { useContext, useRef, useEffect, type RefObject, useState } from "react";
import { OverlayAppIdContext } from "./utils";
import { LogicalPosition, LogicalSize } from "@tauri-apps/api/dpi";
import { Webview } from "@tauri-apps/api/webview";
import { currentMonitor, getCurrentWindow, type Monitor, Window as TauriWindow } from "@tauri-apps/api/window";
import { invoke } from "@tauri-apps/api/core";
import { useGlobal } from "./components/useGlobal";
import { usePython } from "./components/usePython";

const isTauri = typeof window !== "undefined" && !!(window as any).__TAURI__;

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

export interface BrowserAppProps {
    width: number;
    height: number;
    opacity: number;
    contentProtectedWindowRef: RefObject<TauriWindow | null>;
    browserWindowRef: RefObject<TauriWindow | null>;
    monitorRef: RefObject<Monitor | null>;
    url?: string;
    css?: string;
    invisible?: boolean;
    contentProtection?: boolean;
}

/**
 * Stable BrowserApp component — receives browser settings as props.
 * Changing any individual prop triggers the matching useEffect without remounting.
 */
export const BrowserApp = React.memo(function BrowserApp({
    width,
    height,
    opacity,
    contentProtectedWindowRef,
    browserWindowRef,
    monitorRef,
    url,
    css,
    invisible,
    contentProtection,
}: BrowserAppProps) {
    const containerRef = useRef<HTMLDivElement>(null);
    const id = useContext(OverlayAppIdContext);
    const webviewRef = useRef<Webview | null>(null);
    const cssRef = useRef(css);
    cssRef.current = css;
    const isFirstRender = useRef(true);
    const [isEditing] = useGlobal('overlay-editing', { initialValue: false });
    const isEditingRef = useRef(isEditing)
    isEditingRef.current = isEditing;
    const invisibleRef = useRef(invisible)
    invisibleRef.current = invisible;
    const [isContextMenuOpen] = useGlobal('overlay-context-menu-open', { initialValue: false });
    const isContextMenuOpenRef = useRef(isContextMenuOpen)
    isContextMenuOpenRef.current = isContextMenuOpen;
    const [dialog] = useGlobal<string>("overlay-app-dialog", { initialValue: '' })
    
    const [addBrowserOpen] = useGlobal<boolean>('add-browser-open', { initialValue: false });
    
    const [addSourceType] = useGlobal<string | null>('add-source-type', { initialValue: null });
    const [editingAppId] = useGlobal<string | null>('overlay-editing-app-id', { initialValue: null });
    const [editingBrowserId] = useGlobal<string | null>('browser-editing-app-id', { initialValue: null });

    const [showTaskDialog] = useGlobal('showTaskDialog', { initialValue: false })
    const [showMcpDialog] = useGlobal('showMcpDialog', { initialValue: false })
    const [showCredentialsDialog] = useGlobal('showCredentialsDialog', { initialValue: false })
    const [showLocalModelDialog] = useGlobal('showLocalModelDialog', { initialValue: false })
    const [showCustomEndpointDialog] = useGlobal('showCustomEndpointDialog', { initialValue: false })
    const [showAgentsDialog] = useGlobal<boolean>('showAgentsDialog', { initialValue: false })
    const [showToolsDialog] = useGlobal('showToolsDialog', { initialValue: false });
    const [isCreateTask] = useGlobal('overlay-create-task', { initialValue: false });
    const [setupModel] = useGlobal('setupModel', { initialValue: false })
    const [chatId] = useGlobal<string | null>('chatId', { initialValue: null })
    const [agentId] = useGlobal<string | null>('agentId', { initialValue: null })
    const [fullscreen, setFullscreen] = useState(false);
    const fullscreenRef = useRef(fullscreen)
    fullscreenRef.current = fullscreen

    const isDialogOpenRef = useRef(addBrowserOpen || dialog !== "" || editingBrowserId !== null || addSourceType !== null || editingAppId !== null || chatId !== null || agentId !== null || (setupModel && isEditing) || showTaskDialog || showMcpDialog || showCredentialsDialog || showLocalModelDialog || showCustomEndpointDialog || showAgentsDialog || showToolsDialog || isCreateTask)
    isDialogOpenRef.current = addBrowserOpen || dialog !== "" || editingBrowserId !== null || addSourceType !== null || editingAppId !== null || chatId !== null || agentId !== null || (setupModel && isEditing) || showTaskDialog || showMcpDialog || showCredentialsDialog || showLocalModelDialog || showCustomEndpointDialog || showAgentsDialog || showToolsDialog || isCreateTask

    const { pyInvoke } = usePython();

    useEffect(() => {
        (async () => {
            console.warn("[URL] ", url);
            if (url) {
                const targetUrl = normalizeUrl(url);
                if (!targetUrl) return;
                console.warn("[Target URL] ", targetUrl);
                await pyInvoke('eval', { label: `webview-agent-${id}`, script: `window.location.href = '${targetUrl}'` });
            }
        })()
    }, [url]);

    useEffect(() => {
        if (isFirstRender.current) {
            isFirstRender.current = false;
            return;
        }
        if (!isTauri || !id) return;
        const label = `webview-agent-${id}`;
        invoke('eval_in_webview', { label, script: "window.location.reload()" })
            .catch(err => console.error("[BrowserOverlay] reload failed:", err));
    }, [css]);

    // Resolve the webview by label once the id is available
    useEffect(() => {
        if (!isTauri || !id) return;
        const label = `webview-agent-${id}`;
        Webview.getByLabel(label).then(w => {
            if (w) webviewRef.current = w;
        }).catch(err => console.error(`[BrowserOverlay] getByLabel(${label}) failed:`, err));
        return () => {
            if (webviewRef.current) {
                webviewRef.current.close().catch(err => console.error("[BrowserOverlay] Error closing webview on unmount:", err));
            }
        };
    }, [id]);

    useEffect(() => {
        const label = `webview-agent-${id}`;
        Webview.getByLabel(label).then(wv => {
            if (wv && !webviewRef.current) {
                webviewRef.current = wv;
            }
        }).catch(err => console.error("[BrowserOverlay] getByLabel failed:", err));

        const onCreated = async (event: Event) => {
            const { detail } = event as CustomEvent;
            if (detail.id === id && !webviewRef.current) {
                webviewRef.current = await Webview.getByLabel(label)
                const currentCss = cssRef.current;
                if (currentCss) {
                    const escaped = currentCss.replace(/\\/g, '\\\\').replace(/`/g, '\\`');
                    const script = `
(function() {
    var style = document.getElementById('__clawtaskbar_injected_css__');
    if (!style) {
        style = document.createElement('style');
        style.id = '__clawtaskbar_injected_css__';
        document.head.appendChild(style);
    }
    style.textContent = \`${escaped}\`;
})();
`;
                    await invoke('eval_in_webview', { label: label, script });
                }
            }
        }
        const onPageLoaded = async (event: Event) => {
            const { detail } = event as CustomEvent;
            if (detail.target === `webview-agent-${id}`) {
                const currentCss = cssRef.current;
                if (currentCss) {
                    const escaped = currentCss.replace(/\\/g, '\\\\').replace(/`/g, '\\`');
                    const script = `
(function() {
    var style = document.getElementById('__clawtaskbar_injected_css__');
    if (!style) {
        style = document.createElement('style');
        style.id = '__clawtaskbar_injected_css__';
        document.head.appendChild(style);
    }
    style.textContent = \`${escaped}\`;
})();
`;
                    await invoke('eval_in_webview', { label: label, script });
                }
            }
        }
        // TODO
        // const checkFullscreen = async (e: Event) => {
        //     const { detail } = e as CustomEvent;
        //     if (detail.label === `webview-agent-${id}`) {
        //         setFullscreen(detail.isFullscreen);
        //     }
        // };

        // window.addEventListener('fullscreen_changed', checkFullscreen);
        window.addEventListener('new-webview-created', onCreated)
        window.addEventListener('update_location', onPageLoaded)
        return () => {
            // window.removeEventListener('fullscreen_changed', checkFullscreen);
            window.removeEventListener('new-webview-created', onCreated)
            window.removeEventListener('update_location', onPageLoaded)
        }
    }, []);

    useEffect(() => {
        if (browserWindowRef.current && webviewRef.current && contentProtectedWindowRef.current) {
            webviewRef.current.reparent(contentProtection ? contentProtectedWindowRef.current : browserWindowRef.current);
        }
    }, [contentProtection]);

    // Show/hide the webview based on the invisible flag
    useEffect(() => {
        if (!isTauri) return;
        const webview = webviewRef.current;
        if (!webview) return;
        if (invisible) {

        } else {

        }
    }, [invisible]);  // re-runs whenever invisible prop changes via a new createBrowserApp call

    // Observe containerRef for size AND position changes, then sync the Tauri webview
    useEffect(() => {
        if (!isTauri) return;
        const el = containerRef.current;
        if (!el) return;

        // Cache the Tauri window's inner (physical) position and scale factor so we
        // can convert DOM bounding-client-rect (logical CSS px) to logical screen coords.
        let winInnerPos = { x: 0, y: 0 };  // physical pixels
        let scaleFactor = 1;
        let active = true;

        const win = getCurrentWindow();

        // Prime the cache
        Promise.all([
            win.innerPosition(),
            win.scaleFactor(),
        ]).then(([pos, scale]) => {
            if (!active) return;
            winInnerPos = pos;
            scaleFactor = scale;
        }).catch(err => console.error("[BrowserOverlay] init position/scale failed:", err));

        // Keep cache up-to-date when the host window moves or is resized
        const cleanups: Array<() => void> = [];

        win.onMoved(({ payload: pos }) => {
            if (active) winInnerPos = pos;
        }).then(u => { if (active) cleanups.push(u); else u(); })
            .catch(err => console.error("[BrowserOverlay] onMoved failed:", err));

        win.onResized(() => {
            win.innerPosition().then(pos => {
                if (active) winInnerPos = pos;
            }).catch(() => { });
        }).then(u => { if (active) cleanups.push(u); else u(); })
            .catch(err => console.error("[BrowserOverlay] onResized failed:", err));

        win.onScaleChanged(({ payload }) => {
            if (active) scaleFactor = payload.scaleFactor;
        }).then(u => { if (active) cleanups.push(u); else u(); })
            .catch(err => console.error("[BrowserOverlay] onScaleChanged failed:", err));

        // Track last synced rect to avoid redundant IPC calls
        let lastRect = { x: 0, y: 0, w: 0, h: 0 };
        let rafId = 0;

        const syncWebview = () => {
            if (!active) return;
            rafId = requestAnimationFrame(syncWebview);

            const webview = webviewRef.current;
            if (!webview) return;

            const rect = el.getBoundingClientRect();
            if (!rect.width || !rect.height) return;

            // rect is in logical CSS px relative to the viewport (top-left = 0,0).
            // Convert to logical screen coordinates:
            //   logicalScreen = (winInnerPos_physical / scale) + rect_logical
            const logicalWinX = winInnerPos.x / scaleFactor;
            const logicalWinY = winInnerPos.y / scaleFactor;
            if (monitorRef.current) {
                const x = (fullscreenRef.current || isContextMenuOpenRef.current || isDialogOpenRef.current || (isEditingRef.current ? false : invisibleRef.current)) ? (fullscreenRef.current ? 0 : -monitorRef.current.size.width) : Math.round(logicalWinX + rect.left);
                const y = (fullscreenRef.current || isContextMenuOpenRef.current || isDialogOpenRef.current || (isEditingRef.current ? false : invisibleRef.current)) ? (fullscreenRef.current ? 0 : -monitorRef.current.size.height) : Math.round(logicalWinY + rect.top);
                const w = (fullscreenRef.current || isContextMenuOpenRef.current || isDialogOpenRef.current || (isEditingRef.current ? false : invisibleRef.current)) ? monitorRef.current.size.width : Math.round(rect.width);
                const h = (fullscreenRef.current || isContextMenuOpenRef.current || isDialogOpenRef.current || (isEditingRef.current ? false : invisibleRef.current)) ? monitorRef.current.size.height : Math.round(rect.height);

                if (x === lastRect.x && y === lastRect.y && w === lastRect.w && h === lastRect.h) return;
                lastRect = { x, y, w, h };

                webview.setPosition(new LogicalPosition(x, y))
                    .catch(err => console.error("[BrowserOverlay] setPosition failed:", err));
                webview.setSize(new LogicalSize(w, h))
                    .catch(err => console.error("[BrowserOverlay] setSize failed:", err));
            }
        };

        // Also use ResizeObserver to trigger an immediate sync on size changes
        const ro = new ResizeObserver(() => {
            // Next rAF tick will pick it up; no extra work needed here
        });
        ro.observe(el);

        // Start the rAF loop
        rafId = requestAnimationFrame(syncWebview);

        return () => {
            active = false;
            cancelAnimationFrame(rafId);
            ro.disconnect();
            cleanups.forEach(u => u());
        };
    }, [id]); // re-run if id changes (new webview)

    return (
        <div
            data-tauri-cursor-region="true"
            data-app-id={id}
            data-content-protection={contentProtection ? "true" : undefined}
            data-invisible={invisible ? "true" : undefined}
            className="browser-app-content border bg-card"
            style={{
                width,
                height,
                opacity: !isEditing  || (chatId !== null || agentId !== null || (setupModel && isEditing) || showTaskDialog || showMcpDialog || showCredentialsDialog || showLocalModelDialog || showCustomEndpointDialog || showAgentsDialog || showToolsDialog || isCreateTask) ? 0 : opacity,
                borderRadius: 4,
                padding: '0.25px',
                position: 'relative',
                pointerEvents: invisible ? 'none' : 'auto',
            }}
        >
            {JSON.stringify(editingAppId)}
            {typeof editingAppId}
            <div
                ref={containerRef}
                style={{
                    width: '100%',
                    height: '100%',
                }}
            />
        </div>
    );
});

/**
 * createBrowserApp — backward-compatible factory shim.
 * Returns a new wrapper component per call (same behaviour as before for
 * call-sites that store `App` in state), but the inner BrowserApp instance
 * is now stable across prop identity changes.
 *
 * Prefer rendering <BrowserApp {...app.browser} ... /> directly in
 * OverlayAppItem to avoid the new-reference-on-every-change problem.
 */
export function createBrowserApp(
    width: number,
    height: number,
    opacity: number,
    contentProtectedWindowRef: RefObject<TauriWindow | null>,
    browserWindowRef: RefObject<TauriWindow | null>,
    monitorRef: RefObject<Monitor | null>,
    url?: string,
    css?: string,
    invisible?: boolean,
    contentProtection?: boolean,
): React.ComponentType {
    const BrowserAppWrapper = React.memo(() => (
        <BrowserApp
            width={width}
            height={height}
            opacity={opacity}
            contentProtectedWindowRef={contentProtectedWindowRef}
            browserWindowRef={browserWindowRef}
            monitorRef={monitorRef}
            url={url}
            css={css}
            invisible={invisible}
            contentProtection={contentProtection}
        />
    ));
    BrowserAppWrapper.displayName = 'BrowserApp';
    return BrowserAppWrapper;
}
