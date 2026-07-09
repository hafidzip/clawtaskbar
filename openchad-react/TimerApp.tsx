import React, { useState, useEffect, useRef, useCallback, useContext } from 'react';
import { Play, Pause, RotateCcw } from 'lucide-react';
import { OverlayAppIdContext } from './utils';
import { useDatabaseImpl } from './components/useDatabase';

// ── SVG ring helper ──────────────────────────────────────────────────────────
const RADIUS = 54;
const CIRC = 2 * Math.PI * RADIUS;

function Ring({ progress, color }: { progress: number; color: string }) {
    const offset = CIRC * (1 - progress);
    return (
        <svg width={140} height={140} viewBox="0 0 140 140" style={{ transform: 'rotate(-90deg)' }}>
            {/* Track */}
            <circle cx={70} cy={70} r={RADIUS} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth={10} />
            {/* Progress */}
            <circle
                cx={70} cy={70} r={RADIUS}
                fill="none"
                stroke={color}
                strokeWidth={10}
                strokeLinecap="round"
                strokeDasharray={CIRC}
                strokeDashoffset={offset}
                style={{ transition: 'stroke-dashoffset 0.5s linear, stroke 0.3s' }}
            />
        </svg>
    );
}



// ── Modes ────────────────────────────────────────────────────────────────────
const MODES = {
    focus: { label: 'Focus', defaultMins: 25, color: '#F97316' },
    break: { label: 'Break', defaultMins: 5, color: '#818CF8' },
} as const;

type Mode = keyof typeof MODES;

// ── Timer state shape stored in a ref (no re-renders during countdown) ───────
interface LS {
    mode: Mode;
    totalSecs: number;
    remaining: number;
    running: boolean;
    focusMins: number;
    breakMins: number;
    lastUpdated?: number;
}

// ── Component ────────────────────────────────────────────────────────────────
export default function TimerApp() {
    const [, forceRender] = useState(0);
    const tick = useCallback(() => forceRender(n => n + 1), []);
    const id = useContext(OverlayAppIdContext);

    const defaultLS: LS = {
        mode: 'focus',
        totalSecs: 25 * 60,
        remaining: 25 * 60,
        running: false,
        focusMins: 25,
        breakMins: 5,
    };

    const [timerState, setTimerState, { ready }] = useDatabaseImpl<LS>(`timer-state-${id}`, {
        initialValue: defaultLS
    });

    const s = useRef<LS>(defaultLS);

    // Interval ref
    const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

    const startTick = useCallback(() => {
        if (intervalRef.current) return;
        intervalRef.current = setInterval(() => {
            if (s.current.remaining <= 0) {
                s.current.running = false;
                clearInterval(intervalRef.current!);
                intervalRef.current = null;
                s.current.lastUpdated = Date.now();
                setTimerState({ ...s.current });
                tick();
                return;
            }
            s.current.remaining -= 1;
            s.current.lastUpdated = Date.now();
            setTimerState({ ...s.current });
            tick();
        }, 1000);
    }, [tick, setTimerState]);

    const stopTick = useCallback(() => {
        if (intervalRef.current) {
            clearInterval(intervalRef.current);
            intervalRef.current = null;
        }
    }, []);

    // Load persisted state once database is ready
    useEffect(() => {
        if (!ready || !timerState) return;

        let loadedRemaining = timerState.remaining ?? 25 * 60;
        let loadedRunning = timerState.running ?? false;

        // Subtract elapsed time if timer was running when app was closed
        if (loadedRunning && timerState.lastUpdated) {
            const elapsed = Math.floor((Date.now() - timerState.lastUpdated) / 1000);
            loadedRemaining = Math.max(0, loadedRemaining - elapsed);
            if (loadedRemaining <= 0) loadedRunning = false;
        }

        s.current = {
            mode: timerState.mode || 'focus',
            totalSecs: timerState.totalSecs ?? 25 * 60,
            remaining: loadedRemaining,
            running: loadedRunning,
            focusMins: timerState.focusMins ?? 25,
            breakMins: timerState.breakMins ?? 5,
            lastUpdated: Date.now(),
        };

        if (s.current.running && s.current.remaining > 0) {
            startTick();
        } else {
            stopTick();
        }
        tick();
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [ready]);

    useEffect(() => () => stopTick(), [stopTick]);

    // ── Direct Time Editing State ───────────────────────────────────────────
    const [isEditingTime, setIsEditingTime] = useState(false);
    const [editMins, setEditMins] = useState('');
    const [editSecs, setEditSecs] = useState('');

    const minsInputRef = useRef<HTMLInputElement>(null);
    const secsInputRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        if (isEditingTime) {
            setTimeout(() => {
                if (minsInputRef.current) {
                    minsInputRef.current.focus();
                    minsInputRef.current.select();
                }
            }, 50);
        }
    }, [isEditingTime]);

    // ── Actions ──────────────────────────────────────────────────────────────
    const togglePlay = () => {
        if (s.current.remaining <= 0) return;
        s.current.running = !s.current.running;
        s.current.lastUpdated = Date.now();
        if (s.current.running) startTick(); else stopTick();
        setTimerState({ ...s.current });
        tick();
    };

    const reset = () => {
        stopTick();
        const total = s.current.mode === 'focus'
            ? s.current.focusMins * 60
            : s.current.breakMins * 60;
        s.current.running = false;
        s.current.totalSecs = total;
        s.current.remaining = total;
        s.current.lastUpdated = Date.now();
        setTimerState({ ...s.current });
        tick();
    };

    const switchMode = (mode: Mode) => {
        stopTick();
        const mins = mode === 'focus' ? s.current.focusMins : s.current.breakMins;
        s.current.mode = mode;
        s.current.running = false;
        s.current.totalSecs = mins * 60;
        s.current.remaining = mins * 60;
        s.current.lastUpdated = Date.now();
        setTimerState({ ...s.current });
        tick();
    };

    const adjustMins = (delta: number) => {
        if (s.current.running) return;
        const mode = s.current.mode;
        if (mode === 'focus') {
            s.current.focusMins = Math.max(1, Math.min(90, s.current.focusMins + delta));
            s.current.totalSecs = s.current.focusMins * 60;
            s.current.remaining = s.current.focusMins * 60;
        } else {
            s.current.breakMins = Math.max(1, Math.min(60, s.current.breakMins + delta));
            s.current.totalSecs = s.current.breakMins * 60;
            s.current.remaining = s.current.breakMins * 60;
        }
        s.current.lastUpdated = Date.now();
        setTimerState({ ...s.current });
        tick();
    };

    // ── Input Event Handlers ────────────────────────────────────────────────
    const handleMinsChange = (val: string) => {
        const clean = val.replace(/\D/g, '').slice(0, 2);
        setEditMins(clean);
        if (clean.length === 2 && secsInputRef.current) {
            secsInputRef.current.focus();
            secsInputRef.current.select();
        }
    };

    const handleSecsChange = (val: string) => {
        const clean = val.replace(/\D/g, '').slice(0, 2);
        setEditSecs(clean);
    };

    const saveTimeEdit = () => {
        let m = parseInt(editMins, 10);
        let sVal = parseInt(editSecs, 10);
        if (isNaN(m)) m = 0;
        if (isNaN(sVal)) sVal = 0;

        // Clamp seconds
        if (sVal > 59) {
            sVal = 59;
        }

        // Clamp total time
        let total = m * 60 + sVal;
        if (total < 1) total = 1;
        if (total > 5999) total = 5999; // 99:59 max

        s.current.totalSecs = total;
        s.current.remaining = total;

        // Sync back focus/break minutes setting
        const calculatedMins = Math.max(1, Math.round(total / 60));
        if (s.current.mode === 'focus') {
            s.current.focusMins = calculatedMins;
        } else {
            s.current.breakMins = calculatedMins;
        }

        s.current.lastUpdated = Date.now();
        setTimerState({ ...s.current });
        setIsEditingTime(false);
        tick();
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Enter') {
            saveTimeEdit();
        } else if (e.key === 'Escape') {
            setIsEditingTime(false);
        }
    };

    const handleBlur = (e: React.FocusEvent<HTMLInputElement>) => {
        const nextTarget = e.relatedTarget as HTMLElement;
        if (nextTarget === minsInputRef.current || nextTarget === secsInputRef.current) {
            return;
        }
        saveTimeEdit();
    };

    // ── Derived ──────────────────────────────────────────────────────────────
    const { mode, remaining, totalSecs, running } = s.current;
    const cfg = MODES[mode];
    const progress = totalSecs > 0 ? remaining / totalSecs : 0;
    const mins = String(Math.floor(remaining / 60)).padStart(2, '0');
    const secs = String(remaining % 60).padStart(2, '0');
    const hasStarted = remaining < totalSecs;

    return (
        <div
            data-tauri-cursor-region="true"
            style={{
                width: 250,
                background: 'rgba(30,31,40,0.97)',
                borderRadius: 18,
                padding: '20px 16px 16px',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 14,
                boxShadow: '0 8px 32px rgba(0,0,0,0.5)',
                border: '1px solid rgba(255,255,255,0.06)',
                userSelect: 'none',
                fontFamily: "'Inter', system-ui, sans-serif",
            }}
        >
            {/* ── Ring + play/pause button ── */}
            <div style={{ position: 'relative', width: 140, height: 140 }}>
                <Ring progress={running || hasStarted ? progress : 1} color={running || hasStarted ? cfg.color : 'rgba(255,255,255,0.15)'} />
                {/* Center button */}
                <button
                    onClick={togglePlay}
                    data-tauri-cursor-region="true"
                    style={{
                        position: 'absolute',
                        inset: 0,
                        margin: 'auto',
                        width: 56,
                        height: 56,
                        borderRadius: '50%',
                        background: running || hasStarted ? cfg.color : 'rgba(255,255,255,0.10)',
                        border: 'none',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: '#fff',
                        transition: 'background 0.2s, transform 0.1s',
                        boxShadow: running || hasStarted ? `0 0 18px ${cfg.color}55` : 'none',
                    }}
                    onMouseDown={e => (e.currentTarget.style.transform = 'scale(0.92)')}
                    onMouseUp={e => (e.currentTarget.style.transform = 'scale(1)')}
                    onMouseLeave={e => (e.currentTarget.style.transform = 'scale(1)')}
                >
                    {running ? <Pause size={18} fill="currentColor" stroke="none" /> : <Play size={20} fill="currentColor" stroke="none" />}
                </button>
            </div>

            {/* ── Time display ── */}
            {running || hasStarted ? (
                <div style={{ textAlign: 'center', lineHeight: 1 }}>
                    <div style={{ fontSize: 32, fontWeight: 700, color: '#fff', letterSpacing: 2, fontVariantNumeric: 'tabular-nums' }}>
                        {mins}:{secs}
                    </div>
                    <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.45)', marginTop: 4, letterSpacing: 1, textTransform: 'uppercase' }}>
                        {cfg.label}
                    </div>
                </div>
            ) : (
                /* Stopped: show +/– controls or input editor */
                <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                    <button
                        onClick={() => adjustMins(-1)}
                        data-tauri-cursor-region="true"
                        style={adjBtnStyle}
                        onMouseEnter={e => {
                            e.currentTarget.style.borderColor = 'rgba(255,255,255,0.3)';
                            e.currentTarget.style.background = 'rgba(255,255,255,0.08)';
                            e.currentTarget.style.color = '#fff';
                        }}
                        onMouseLeave={e => {
                            e.currentTarget.style.borderColor = 'rgba(255,255,255,0.12)';
                            e.currentTarget.style.background = 'rgba(255,255,255,0.04)';
                            e.currentTarget.style.color = 'rgba(255,255,255,0.6)';
                        }}
                    >−</button>

                    {isEditingTime ? (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                            <input
                                ref={minsInputRef}
                                type="text"
                                value={editMins}
                                onChange={e => handleMinsChange(e.target.value)}
                                onKeyDown={handleKeyDown}
                                onBlur={handleBlur}
                                style={inputStyle}
                                placeholder="00"
                            />
                            <span style={{ fontSize: 24, fontWeight: 700, color: 'rgba(255,255,255,0.3)' }}>:</span>
                            <input
                                ref={secsInputRef}
                                type="text"
                                value={editSecs}
                                onChange={e => handleSecsChange(e.target.value)}
                                onKeyDown={handleKeyDown}
                                onBlur={handleBlur}
                                style={inputStyle}
                                placeholder="00"
                            />
                        </div>
                    ) : (
                        <div
                            onClick={() => {
                                setIsEditingTime(true);
                                setEditMins(mins);
                                setEditSecs(secs);
                            }}
                            style={{
                                fontSize: 28,
                                fontWeight: 700,
                                color: '#fff',
                                letterSpacing: 2,
                                minWidth: 90,
                                textAlign: 'center',
                                cursor: 'pointer',
                                padding: '2px 8px',
                                borderRadius: 8,
                                transition: 'background 0.2s, color 0.2s',
                                fontVariantNumeric: 'tabular-nums',
                            }}
                            onMouseEnter={e => {
                                e.currentTarget.style.background = 'rgba(255, 255, 255, 0.06)';
                                e.currentTarget.style.color = cfg.color;
                            }}
                            onMouseLeave={e => {
                                e.currentTarget.style.background = 'transparent';
                                e.currentTarget.style.color = '#fff';
                            }}
                            title="Click to edit time"
                        >
                            {mins}:{secs}
                        </div>
                    )}

                    <button
                        onClick={() => adjustMins(1)}
                        data-tauri-cursor-region="true"
                        style={adjBtnStyle}
                        onMouseEnter={e => {
                            e.currentTarget.style.borderColor = 'rgba(255,255,255,0.3)';
                            e.currentTarget.style.background = 'rgba(255,255,255,0.08)';
                            e.currentTarget.style.color = '#fff';
                        }}
                        onMouseLeave={e => {
                            e.currentTarget.style.borderColor = 'rgba(255,255,255,0.12)';
                            e.currentTarget.style.background = 'rgba(255,255,255,0.04)';
                            e.currentTarget.style.color = 'rgba(255,255,255,0.6)';
                        }}
                    >+</button>
                </div>
            )}

            {/* ── Bottom row: reset + mode tabs ── */}
            <div style={{ display: 'flex', alignItems: 'center', width: '100%', justifyContent: 'space-between' }}>
                {/* Reset */}
                <button
                    onClick={reset}
                    disabled={remaining === totalSecs && !running}
                    data-tauri-cursor-region="true"
                    style={{
                        width: 30, height: 30,
                        borderRadius: '50%',
                        border: '1.5px solid rgba(255,255,255,0.12)',
                        background: 'transparent',
                        color: (remaining === totalSecs && !running) ? 'rgba(255,255,255,0.2)' : 'rgba(255,255,255,0.5)',
                        cursor: (remaining === totalSecs && !running) ? 'default' : 'pointer',
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        transition: 'all 0.15s ease',
                        opacity: (remaining === totalSecs && !running) ? 0.35 : 1,
                    }}
                    onMouseEnter={e => {
                        if (!(remaining === totalSecs && !running)) {
                            e.currentTarget.style.color = '#fff';
                            e.currentTarget.style.borderColor = 'rgba(255,255,255,0.4)';
                        }
                    }}
                    onMouseLeave={e => {
                        if (!(remaining === totalSecs && !running)) {
                            e.currentTarget.style.color = 'rgba(255,255,255,0.5)';
                            e.currentTarget.style.borderColor = 'rgba(255,255,255,0.12)';
                        }
                    }}
                    title="Reset"
                >
                    <RotateCcw size={14} />
                </button>

                {/* Mode tabs */}
                <div style={{ display: 'flex', gap: 6 }}>
                    {(Object.keys(MODES) as Mode[]).map(m => (
                        <button
                            key={m}
                            onClick={() => switchMode(m)}
                            data-tauri-cursor-region="true"
                            style={{
                                padding: '4px 12px',
                                borderRadius: 20,
                                border: mode === m ? `1.5px solid ${MODES[m].color}` : '1.5px solid rgba(255,255,255,0.12)',
                                background: mode === m ? `${MODES[m].color}22` : 'transparent',
                                color: mode === m ? MODES[m].color : 'rgba(255,255,255,0.4)',
                                fontSize: 11.5,
                                fontWeight: 600,
                                cursor: 'pointer',
                                transition: 'all 0.15s',
                                letterSpacing: 0.3,
                            }}
                        >
                            {MODES[m].label}
                        </button>
                    ))}
                </div>

                {/* Spacer to balance reset button */}
                <div style={{ width: 30 }} />
            </div>
        </div>
    );
}

const adjBtnStyle: React.CSSProperties = {
    width: 32,
    height: 32,
    borderRadius: '50%',
    border: '1px solid rgba(255,255,255,0.12)',
    background: 'rgba(255,255,255,0.04)',
    color: 'rgba(255,255,255,0.6)',
    fontSize: 16,
    fontWeight: 600,
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    transition: 'all 0.15s ease',
};

const inputStyle: React.CSSProperties = {
    width: 42,
    height: 34,
    fontSize: 24,
    fontWeight: 700,
    color: '#fff',
    background: 'rgba(255,255,255,0.05)',
    border: '1px solid rgba(255,255,255,0.15)',
    borderRadius: 6,
    textAlign: 'center',
    outline: 'none',
    fontVariantNumeric: 'tabular-nums',
    caretColor: '#ef4444',
};
