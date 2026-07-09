import React, { useState, useEffect, useRef, useCallback, useContext } from 'react';
import { OverlayAppIdContext } from './utils';
import { useDatabaseImpl } from './components/useDatabase';

// ── Icon helpers ─────────────────────────────────────────────────────────────
function PlayIcon() {
    return (
        <svg width={18} height={18} viewBox="0 0 24 24" fill="currentColor">
            <path d="M8 5v14l11-7z" />
        </svg>
    );
}

function PauseIcon() {
    return (
        <svg width={16} height={16} viewBox="0 0 24 24" fill="currentColor">
            <path d="M6 19h4V5H6zm8-14v14h4V5z" />
        </svg>
    );
}

function ResetIcon() {
    return (
        <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
            <polyline points="1 4 1 10 7 10" />
            <path d="M3.51 15a9 9 0 1 0 .49-4.5" />
        </svg>
    );
}

// ── Format helpers ────────────────────────────────────────────────────────────
function formatMs(ms: number): { main: string; centis: string } {
    const totalSeconds = Math.floor(ms / 1000);
    const centis = Math.floor((ms % 1000) / 10);
    const seconds = totalSeconds % 60;
    const minutes = Math.floor(totalSeconds / 60) % 60;
    const hours = Math.floor(totalSeconds / 3600);

    const main = hours > 0
        ? `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
        : `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;

    return { main, centis: String(centis).padStart(2, '0') };
}

// ─────────────────────────────────────────────────────────────────────────────
// StopwatchApp
// ─────────────────────────────────────────────────────────────────────────────
interface SW {
    baseElapsed: number;  // ms elapsed before last start
    startedAt: number | null; // wall-clock time of last start, null if paused
}

export default function StopwatchApp() {
    const [elapsed, setElapsed] = useState(0);       // total ms elapsed
    const [running, setRunning] = useState(false);
    const id = useContext(OverlayAppIdContext);
    const startTimeRef = useRef<number | null>(null); // when the last "start" was pressed
    const baseElapsedRef = useRef(0);                  // elapsed before last start

    const defaultSW: SW = { baseElapsed: 0, startedAt: null };
    const [swState, setSwState, { ready }] = useDatabaseImpl<SW>(`stopwatch-state-${id}`, {
        initialValue: defaultSW
    });

    // Load persisted state once database is ready
    useEffect(() => {
        if (!ready || !swState) return;
        const { baseElapsed, startedAt } = swState;
        baseElapsedRef.current = baseElapsed ?? 0;
        if (startedAt) {
            // Was running — compute current elapsed from wall clock
            startTimeRef.current = startedAt;
            const currentElapsed = baseElapsed + (Date.now() - startedAt);
            setElapsed(currentElapsed);
            setRunning(true);
        } else {
            startTimeRef.current = null;
            setElapsed(baseElapsed ?? 0);
            setRunning(false);
        }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [ready]);

    // ── Tick ─────────────────────────────────────────────────────────────────
    useEffect(() => {
        if (!running) return;
        const id = setInterval(() => {
            setElapsed(baseElapsedRef.current + (Date.now() - (startTimeRef.current ?? Date.now())));
        }, 30);
        return () => clearInterval(id);
    }, [running]);

    // ── Controls ──────────────────────────────────────────────────────────────
    const toggle = useCallback(() => {
        if (running) {
            // Pause — save elapsed so far
            baseElapsedRef.current = elapsed;
            startTimeRef.current = null;
            setRunning(false);
            setSwState({ baseElapsed: elapsed, startedAt: null });
        } else {
            // Start
            const now = Date.now();
            startTimeRef.current = now;
            setRunning(true);
            setSwState({ baseElapsed: baseElapsedRef.current, startedAt: now });
        }
    }, [running, elapsed, setSwState]);

    const reset = useCallback(() => {
        setRunning(false);
        setElapsed(0);
        baseElapsedRef.current = 0;
        startTimeRef.current = null;
        setSwState({ baseElapsed: 0, startedAt: null });
    }, [setSwState]);

    // ── Render ────────────────────────────────────────────────────────────────
    const { main, centis } = formatMs(elapsed);

    return (
        <div
            data-tauri-cursor-region="true"
            style={{
                width: 220,
                background: 'rgba(30, 31, 40, 0.97)',
                borderRadius: 20,
                border: '1px solid rgba(255,255,255,0.07)',
                display: 'flex',
                flexDirection: 'column',
                overflow: 'hidden',
                boxShadow: '0 12px 40px rgba(0,0,0,0.6)',
                fontFamily: "'Inter', system-ui, sans-serif",
                userSelect: 'none',
            }}
        >
            {/* ── Main display ─────────────────────────────────────────── */}
            <div style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                padding: '20px 16px',
            }}>
                {/* Big time */}
                <div style={{ display: 'flex', alignItems: 'flex-end', gap: 2 }}>
                    <span style={{
                        fontSize: 38,
                        fontWeight: 200,
                        letterSpacing: '-0.02em',
                        color: '#f4f4f5',
                        fontVariantNumeric: 'tabular-nums',
                        lineHeight: 1,
                    }}>
                        {main}
                    </span>
                    <span style={{
                        fontSize: 18,
                        fontWeight: 300,
                        color: '#a1a1aa',
                        lineHeight: 1,
                        marginBottom: 3,
                        fontVariantNumeric: 'tabular-nums',
                    }}>
                        .{centis}
                    </span>
                </div>

                {/* ── Controls ──────────────────────────────────────────── */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 16 }}>
                    {/* Reset button */}
                    <button
                        onClick={reset}
                        disabled={elapsed === 0}
                        style={{
                            width: 38,
                            height: 38,
                            borderRadius: '50%',
                            border: '1px solid rgba(255,255,255,0.12)',
                            background: 'rgba(255,255,255,0.05)',
                            color: elapsed === 0 ? 'rgba(255,255,255,0.2)' : '#a1a1aa',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            cursor: elapsed === 0 ? 'default' : 'pointer',
                            transition: 'all 0.15s',
                            opacity: elapsed === 0 ? 0.35 : 1,
                        }}
                        onMouseEnter={e => {
                            if (elapsed > 0) {
                                (e.currentTarget as HTMLButtonElement).style.background = 'rgba(255,255,255,0.1)';
                                (e.currentTarget as HTMLButtonElement).style.color = '#fff';
                            }
                        }}
                        onMouseLeave={e => {
                            if (elapsed > 0) {
                                (e.currentTarget as HTMLButtonElement).style.background = 'rgba(255,255,255,0.05)';
                                (e.currentTarget as HTMLButtonElement).style.color = '#a1a1aa';
                            }
                        }}
                        title="Reset"
                    >
                        <ResetIcon />
                    </button>

                    {/* Start / Stop button */}
                    <button
                        onClick={toggle}
                        style={{
                            width: 52,
                            height: 52,
                            borderRadius: '50%',
                            border: 'none',
                            background: running
                                ? 'linear-gradient(135deg, #ef4444, #dc2626)'
                                : 'linear-gradient(135deg, #22c55e, #16a34a)',
                            color: '#fff',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            cursor: 'pointer',
                            boxShadow: running
                                ? '0 0 18px rgba(239,68,68,0.45)'
                                : '0 0 18px rgba(34,197,94,0.45)',
                            transition: 'all 0.2s',
                        }}
                        onMouseEnter={e => {
                            (e.currentTarget as HTMLButtonElement).style.transform = 'scale(1.06)';
                        }}
                        onMouseLeave={e => {
                            (e.currentTarget as HTMLButtonElement).style.transform = 'scale(1)';
                        }}
                    >
                        {running ? <PauseIcon /> : <PlayIcon />}
                    </button>

                    {/* Spacer mirror of reset so play is centred */}
                    <div style={{ width: 38, height: 38 }} />
                </div>
            </div>
        </div>
    );
}
