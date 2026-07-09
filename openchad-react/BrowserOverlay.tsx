import React, { useContext, useRef, useEffect, RefObject } from "react";
import { OverlayAppIdContext } from "./utils";
import { LogicalPosition, LogicalSize } from "@tauri-apps/api/dpi";
import { Webview } from "@tauri-apps/api/webview";
import { getCurrentWindow, Window as TauriWindow } from "@tauri-apps/api/window";

const isTauri = typeof window !== "undefined" && !!(window as any).__TAURI__;

export function createBrowserApp(
    width: number,
    height: number,
    opacity: number,
    contentProtectedWindowRef: RefObject<TauriWindow | null>,
    browserWindowRef: RefObject<TauriWindow | null>,
    url?: string,
    css?: string,
    invisible?: boolean,
    contentProtection?: boolean,
): React.ComponentType {
    const BrowserApp = React.memo(() => {
        const containerRef = useRef<HTMLDivElement>(null);
        const id = useContext(OverlayAppIdContext);
        const webviewRef = useRef<Webview | null>(null);

        // Resolve the webview by label once the id is available
        useEffect(() => {
            if (!isTauri || !id) return;
            const label = `webview-agent-${id}`;
            Webview.getByLabel(label).then(w => {
                if (w) webviewRef.current = w;
            }).catch(err => console.error(`[BrowserOverlay] getByLabel(${label}) failed:`, err));
        }, [id]);

        useEffect(() => {
            if(!browserWindowRef.current && !contentProtectedWindowRef.current) return;
            if (contentProtection) {
                webviewRef.current?.reparent(contentProtectedWindowRef.current!);
            } else {
                webviewRef.current?.reparent(browserWindowRef.current!);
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
                }).catch(() => {});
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

                const x = Math.round(logicalWinX + rect.left);
                const y = Math.round(logicalWinY + rect.top);
                const w = Math.round(rect.width);
                const h = Math.round(rect.height);

                if (x === lastRect.x && y === lastRect.y && w === lastRect.w && h === lastRect.h) return;
                lastRect = { x, y, w, h };

                webview.setPosition(new LogicalPosition(x, y))
                    .catch(err => console.error("[BrowserOverlay] setPosition failed:", err));
                webview.setSize(new LogicalSize(w, h))
                    .catch(err => console.error("[BrowserOverlay] setSize failed:", err));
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
                    opacity: invisible ? 0 : opacity,
                    borderRadius: 4,
                    padding: '0.25px',
                    position: 'relative',
                    pointerEvents: invisible ? 'none' : 'auto',
                }}
            >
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
    BrowserApp.displayName = 'BrowserApp';
    return BrowserApp;
}
