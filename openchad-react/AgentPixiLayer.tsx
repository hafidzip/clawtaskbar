/**
 * AgentPixiLayer.tsx — bitecs ECS + PixiJS rendering layer
 *
 * All 150 agents rendered in a single ParticleContainer draw call.
 * Per-entity data lives in bitecs TypedArrays — zero GC per frame.
 * Enemy sprites and damage numbers are plain PixiJS Sprites on an
 * overlay Container (no DOM, no framer-motion).
 *
 * positionsRef (Float32Array) is written every tick so the HTML overlay
 * can sync bubble positions without any React state updates.
 */

import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { addEntity, removeEntity, addComponent, removeComponent, hasComponent, resetWorld } from 'bitecs';
import { useTick, useApplication } from '@pixi/react';
import {
    ParticleContainer,
    Particle,
    Assets,
    Texture,
    Container as PixiContainer,
    Sprite,
    Text,
    TextStyle,
    Rectangle,
    Graphics,
    BlurFilter,
} from 'pixi.js';
import {
    world,
    Position,
    AgentAnim,
    AgentMeta,
    IsStreaming,
} from './ecs/agentWorld';
import { spawnAgent } from './ecs/agentEntities';

// ─── Constants ────────────────────────────────────────────────────────────────

const WALK_FRAMES   = 8;
const ATTACK_FRAMES = 8;
const WALK_MS       = 100;
const ATTACK_MS     = 70;
const SPRITE_SCALE  = 0.4;  // render at 44 CSS px
const SPRITE_Y      = 160;    // bottom of sprite within 48px canvas (anchorY=1)

const SLIME_SIZE    = 16;
const SLIME_HP      = 3;
const HIT_FRAME     = 3;

// ─── Public types ─────────────────────────────────────────────────────────────

export interface AgentRecord {
    id?:    string | null;
    name?:  string | null;
    agent?: string;
    query?: string;
    rawQuery?: string;
}


export interface AgentLayerHandle {
    /** x position per agent, written every tick — read by HTML overlay via rAF */
    positionsRef:   RefObject<Float32Array>;
    /** 0=walk 1=attack 2=done — written every tick */
    attackStateRef: RefObject<Uint8Array>;
    /** 0=left 1=right — written every tick */
    facingRef:      RefObject<Uint8Array>;
    /** ECS entity IDs parallel to agents array */
    eidsRef:        RefObject<Uint32Array>;
}

interface Props {
    agents:         AgentRecord[];
    containerWidth: number;
    layerHandle:    AgentLayerHandle;
    streamingSet:   ReadonlySet<string>;
}

// ─── Asset loading ────────────────────────────────────────────────────────────

interface Textures {
    walk:   Texture[];
    attack: Texture[];
    slime:  Texture;
}

function loadImage(src: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.src = src;
        img.onload = () => resolve(img);
        img.onerror = (e) => reject(new Error(`Failed to load image from ${src}: ${e}`));
    });
}

/** Fit w×h inside maxDim, preserving aspect ratio. Never upscales. */
function fitDims(w: number, h: number, maxDim: number): { w: number; h: number } {
    const longest = Math.max(w, h);
    if (longest <= maxDim) return { w, h };
    const scale = maxDim / longest;
    return { w: Math.round(w * scale), h: Math.round(h * scale) };
}

async function buildTextureAtlas(): Promise<Textures> {
    const walkUrls   = Array.from({ length: WALK_FRAMES },   (_, i) => `/villager/walk/${i + 1}.png`);
    const attackUrls = Array.from({ length: ATTACK_FRAMES }, (_, i) => `/villager/attack/${i + 1}.png`);

    const [walkImgs, attackImgs, slimeImg] = await Promise.all([
        Promise.all(walkUrls.map(loadImage)),
        Promise.all(attackUrls.map(loadImage)),
        loadImage('/enemies/slime.png'),
    ]);

    const walkDims   = walkImgs.map(img => ({ w: Math.round(img.width * 0.25), h: Math.round(img.height * 0.25) }));
    const attackDims = attackImgs.map(img => ({ w: Math.round(img.width * 0.25), h: Math.round(img.height * 0.25) }));
    const slimeDims  = fitDims(slimeImg.width, slimeImg.height, 16);

    let totalWidth = 0;
    let maxHeight = 0;
    for (const d of walkDims)   { totalWidth += d.w; maxHeight = Math.max(maxHeight, d.h); }
    for (const d of attackDims) { totalWidth += d.w; maxHeight = Math.max(maxHeight, d.h); }
    totalWidth += slimeDims.w;
    maxHeight = Math.max(maxHeight, slimeDims.h);

    const canvas = document.createElement('canvas');
    canvas.width = totalWidth;
    canvas.height = maxHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Failed to get 2D canvas context for atlas baking');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high'; // we're actually downsampling now, not doing a 1:1 copy

    const rects: { x: number; y: number; w: number; h: number }[] = [];
    let currentX = 0;

    for (let i = 0; i < walkImgs.length; i++) {
        const { w, h } = walkDims[i];
        ctx.drawImage(walkImgs[i], currentX, 0, w, h);
        rects.push({ x: currentX, y: 0, w, h });
        currentX += w;
    }
    const walkOffsetCount = walkImgs.length;

    for (let i = 0; i < attackImgs.length; i++) {
        const { w, h } = attackDims[i];
        ctx.drawImage(attackImgs[i], currentX, 0, w, h);
        rects.push({ x: currentX, y: 0, w, h });
        currentX += w;
    }
    const attackOffsetCount = walkOffsetCount + attackImgs.length;

    ctx.drawImage(slimeImg, currentX, 0, slimeDims.w, slimeDims.h);
    rects.push({ x: currentX, y: 0, w: slimeDims.w, h: slimeDims.h });

    const atlasTex = Texture.from(canvas);

    const walkTex = rects.slice(0, walkOffsetCount).map(r => new Texture({
        source: atlasTex.source,
        frame: new Rectangle(r.x, r.y, r.w, r.h),
    }));

    const attackTex = rects.slice(walkOffsetCount, attackOffsetCount).map(r => new Texture({
        source: atlasTex.source,
        frame: new Rectangle(r.x, r.y, r.w, r.h),
    }));

    const slimeTex = new Texture({
        source: atlasTex.source,
        frame: new Rectangle(rects[attackOffsetCount].x, rects[attackOffsetCount].y, rects[attackOffsetCount].w, rects[attackOffsetCount].h),
    });

    return { walk: walkTex, attack: attackTex, slime: slimeTex };
}

// ─── Per-entity enemy state (not in ECS — too dynamic) ───────────────────────

interface EnemyState {
    hp:        number;
    direction: 0 | 1;   // 0=left  1=right
    hitGate:   boolean;
    sprite:    Sprite;
    container: PixiContainer;
}

// ─── Component ────────────────────────────────────────────────────────────────

export function AgentPixiLayer({
    agents,
    containerWidth,
    layerHandle,
    streamingSet,
}: Props) {
    const { app } = useApplication();

    // Keep a ref to streamingSet so the spawn effect can read the latest
    // value without adding it as a reactive dependency (which would cause
    // unnecessary full-respawns whenever streaming state changes).
    const streamingSetRef = useRef<ReadonlySet<string>>(streamingSet);
    streamingSetRef.current = streamingSet;

    // Loaded textures (triggers particle spawn when set)
    const [textures, setTextures] = useState<Textures | null>(null);
    const texturesRef = useRef<Textures | null>(null);

    // ECS entity IDs, parallel to agents[]
    const eidsRef     = useRef<Uint32Array>(new Uint32Array(0));
    layerHandle.eidsRef = eidsRef as RefObject<Uint32Array>;

    // Particles indexed by eid (sparse array is fine — entity IDs are small)
    const particlesRef    = useRef<Array<Particle | null>>([]);
    // Per-entity enemy state
    const enemyStatesRef  = useRef<Record<number, EnemyState | null>>({});
    // Per-entity active slime respawn timeouts
    const activeTimeoutsRef = useRef<Record<number, ReturnType<typeof setTimeout> | null>>({});
    // Active done celebration particles
    const doneParticlesRef = useRef<Array<{
        graphics: Graphics;
        vx: number;
        vy: number;
        alpha: number;
        life: number;
        maxLife: number;
    }>>([]);
    // Timeouts for returning from done state back to walk state
    const doneStateTimeoutsRef = useRef<Record<number, ReturnType<typeof setTimeout> | null>>({});
    // Damage number text pool
    const dmgPoolRef      = useRef<Text[]>([]);
    // Active damage text elements currently animating on screen
    const activeDmgTextsRef = useRef<Text[]>([]);
    // Background layer container for glows (rendered behind pc)
    const bgcRef          = useRef<PixiContainer | null>(null);
    // Active done glows indexed by entity ID
    const doneGlowsRef    = useRef<Record<number, PixiContainer | null>>({});

    // Pixi scene refs
    const pcRef = useRef<ParticleContainer | null>(null);  // agent sprites
    const ocRef = useRef<PixiContainer | null>(null);      // enemy overlay

    // ── Setup: containers + asset loading ────────────────────────────────────
    useEffect(() => {
        if (!app) return;

        const bgc = new PixiContainer();
        app.stage.addChild(bgc);
        bgcRef.current = bgc;

        const pc = new ParticleContainer({
            // `vertex` covers scaleX/scaleY/anchor (needed for the facing flip)
            // `uvs` covers the texture/frame rect (needed for walk/attack frame animation)
            // Both must be `true` or PixiJS treats them as static and only re-uploads
            // on an explicit pc.update() call — which we never make, so they'd
            // otherwise stay frozen at whatever the particle was created with.
            dynamicProperties: { position: true, vertex: true, uvs: true, rotation: false, color: false },
        });
        app.stage.addChild(pc);
        pcRef.current = pc;

        const oc = new PixiContainer();
        app.stage.addChild(oc);
        ocRef.current = oc;

        // Click pass-through: find closest agent on pointer down
        app.stage.eventMode = 'static';
        // Use a fixed rectangle instead of app.screen (may be undefined before renderer is ready)
        app.stage.hitArea   = new Rectangle(0, 0, containerWidth, 48);

        buildTextureAtlas().then(tex => {
            console.log('[TaskBarAgent] Textures loaded successfully:', tex);
            texturesRef.current = tex;
            setTextures(tex);
        }).catch(err => {
            console.error('[TaskBarAgent] Failed to load textures:', err);
        });

        return () => {
            app.stage.removeChild(pc);
            app.stage.removeChild(oc);
            if (bgcRef.current) {
                app.stage.removeChild(bgcRef.current);
                bgcRef.current.destroy({ children: true });
                bgcRef.current = null;
            }
            pc.destroy({ children: true });
            oc.destroy({ children: true });

            // Clear all active timeouts
            // eslint-disable-next-line react-hooks/exhaustive-deps
            Object.values(activeTimeoutsRef.current).forEach(timeout => {
                if (timeout) clearTimeout(timeout);
            });
            activeTimeoutsRef.current = {};

            // Clear all done transition timeouts
            Object.values(doneStateTimeoutsRef.current).forEach(timeout => {
                if (timeout) clearTimeout(timeout);
            });
            doneStateTimeoutsRef.current = {};

            // Clear all done particle graphics
            doneParticlesRef.current.forEach(p => {
                if (!p.graphics.destroyed) {
                    p.graphics.destroy();
                }
            });
            doneParticlesRef.current = [];

            // Clear all active damage text elements
            activeDmgTextsRef.current.forEach(txt => {
                if (!txt.destroyed) {
                    txt.destroy();
                }
            });
            activeDmgTextsRef.current = [];

            // Clear all done glows
            Object.values(doneGlowsRef.current).forEach(glow => {
                if (glow && !glow.destroyed) {
                    glow.destroy({ children: true });
                }
            });
            doneGlowsRef.current = {};
        };
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [app]);

    const containerWidthRef = useRef(containerWidth);
    containerWidthRef.current = containerWidth;

    // ── Keep hitArea in sync with containerWidth on resize ───────────────────
    useEffect(() => {
        if (!app) return;
        app.stage.hitArea = new Rectangle(0, 0, containerWidth, 48);
    }, [app, containerWidth]);

    // ── Spawn / replace particles when agents or textures change ─────────────
    useEffect(() => {
        if (!textures) return;
        const pc  = pcRef.current;
        const oc  = ocRef.current;
        if (!pc || !oc) return;

        // Immediately destroy all done celebration particles
        doneParticlesRef.current.forEach(p => {
            if (!p.graphics.destroyed) {
                oc.removeChild(p.graphics);
                p.graphics.destroy();
            }
        });
        doneParticlesRef.current = [];

        // Immediately destroy all active damage text elements
        activeDmgTextsRef.current.forEach(txt => {
            if (!txt.destroyed) {
                oc.removeChild(txt);
                txt.destroy();
            }
        });
        activeDmgTextsRef.current = [];

        // Reset the world to reclaim entity IDs and start from 0
        resetWorld(world);

        const prevEids = eidsRef.current;
        for (let i = 0; i < prevEids.length; i++) {
            const eid = prevEids[i];

            // Clear any active timeouts for this entity ID
            const timeout = activeTimeoutsRef.current[eid];
            if (timeout) {
                clearTimeout(timeout);
                activeTimeoutsRef.current[eid] = null;
            }
            const doneTimeout = doneStateTimeoutsRef.current[eid];
            if (doneTimeout) {
                clearTimeout(doneTimeout);
                doneStateTimeoutsRef.current[eid] = null;
            }

            // Remove particle (swap-remove from ParticleContainer)
            const p = particlesRef.current[eid];
            if (p) {
                const ch = (pc as any).particleChildren as Particle[];
                const idx = ch.indexOf(p);
                if (idx !== -1) {
                    ch[idx] = ch[ch.length - 1];
                    ch.length--;
                }
                particlesRef.current[eid] = null;
            }

            // Remove enemy overlay
            const es = enemyStatesRef.current[eid];
            if (es) {
                oc.removeChild(es.container);
                es.container.destroy({ children: true });
                enemyStatesRef.current[eid] = null;
            }

            // Remove done glow
            const glow = doneGlowsRef.current[eid];
            if (glow) {
                const bgc = bgcRef.current;
                if (bgc) bgc.removeChild(glow);
                glow.destroy({ children: true });
                doneGlowsRef.current[eid] = null;
            }

            removeEntity(world, eid);
        }

        console.log(`[TaskBarAgent] Spawning ${agents.length} agent particles...`);
        const margin = 20;
        const maxX   = Math.max(100, containerWidth - 80);
        const newEids = new Uint32Array(agents.length);

        for (let i = 0; i < agents.length; i++) {
            const x       = margin + Math.random() * (maxX - margin);
            const targetX = margin + Math.random() * (maxX - margin);
            const speed   = 25 + Math.random() * 25;
            const eid     = spawnAgent(x, targetX, 0, i, speed);
            newEids[i]    = eid;

            const p = new Particle({
                texture:  textures.walk[0],
                anchorX:  0.5,
                anchorY:  1.0,
                scaleX:   SPRITE_SCALE,
                scaleY:   SPRITE_SCALE,
            });
            p.x = x;
            p.y = SPRITE_Y;
            pc.addParticle(p);
            particlesRef.current[eid] = p;
            enemyStatesRef.current[eid] = null;
        }

        eidsRef.current = newEids;

        // ── Immediate streaming sync for newly spawned entities ───────────────
        // The standalone streaming sync effect is declared AFTER this effect so
        // it will run after us when agents changes. But if streamingSet didn't
        // change reference, that effect won't re-fire. We therefore apply the
        // current streaming state here synchronously, immediately after spawn,
        // so no entity starts in the wrong walk/attack state.
        const currentStreamingSet = streamingSetRef.current;
        for (let i = 0; i < agents.length; i++) {
            const eid = newEids[i];
            const id  = agents[i]?.id ?? '';
            if (!!id && currentStreamingSet.has(id)) {
                addComponent(world, eid, IsStreaming);
                AgentAnim.state[eid] = 1; // attack state
            }
            // Walk state (0) is already the default from spawnAgent.
        }

        // Resize shared output arrays
        layerHandle.positionsRef.current   = new Float32Array(agents.length);
        layerHandle.attackStateRef.current = new Uint8Array(agents.length);
        layerHandle.facingRef.current      = new Uint8Array(agents.length);

    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [agents, containerWidth, textures]);

    // ── Sync streaming set → ECS IsStreaming tag ──────────────────────────────
    // Declared AFTER the spawn effect so React fires it second whenever both
    // agents and streamingSet change in the same commit — ensuring eidsRef
    // already holds the freshly spawned entity IDs.
    // The spawn effect also does an inline sync (above) which covers the case
    // where only agents change and streamingSet reference stays the same.
    useEffect(() => {
        const eids = eidsRef.current;
        for (let i = 0; i < eids.length; i++) {
            const eid = eids[i];
            const id  = agents[i]?.id ?? '';
            const shouldStream = !!id && streamingSet.has(id);
            const isStream     = hasComponent(world, eid, IsStreaming);
            if (shouldStream && !isStream) {
                addComponent(world, eid, IsStreaming);
                AgentAnim.state[eid] = 1;

                const doneTimeout = doneStateTimeoutsRef.current[eid];
                if (doneTimeout) {
                    clearTimeout(doneTimeout);
                    doneStateTimeoutsRef.current[eid] = null;
                }
            } else if (!shouldStream && isStream) {
                removeComponent(world, eid, IsStreaming);
                AgentAnim.state[eid] = 2;
                triggerDoneEffect(eid);

                const doneTimeout = doneStateTimeoutsRef.current[eid];
                if (doneTimeout) clearTimeout(doneTimeout);

                doneStateTimeoutsRef.current[eid] = setTimeout(() => {
                    doneStateTimeoutsRef.current[eid] = null;
                    if (AgentAnim.state[eid] === 2) {
                        AgentAnim.state[eid] = 0;
                    }
                }, 4000);
            }
        }
    }, [streamingSet, agents]);

    // ── Done state helpers ────────────────────────────────────────────────────

    const triggerDoneEffect = (eid: number) => {
        const oc = ocRef.current;
        if (!oc) return;

        const agentX = Position.x[eid];

        // 2. Spawn colorful celebration sparkles
        const colors = [
            0x10b981, // Emerald Green
            0x3b82f6, // Sky Blue
            0xfacc15, // Amber Yellow
            0xec4899, // Pink Rose
            0xa855f7  // Purple Violet
        ];

        const doneParticles = doneParticlesRef.current;
        const count = 12 + Math.floor(Math.random() * 6); // 12-17 particles

        for (let i = 0; i < count; i++) {
            const g = new Graphics();
            const color = colors[Math.floor(Math.random() * colors.length)];
            
            const size = 3 + Math.random() * 4; // size 3 to 7
            if (Math.random() > 0.5) {
                // Diamond shape
                g.poly([0, -size, size, 0, 0, size, -size, 0], true).fill(color);
            } else {
                // Circle
                g.circle(0, 0, size / 2).fill(color);
            }

            // Initial position around agent's head
            g.x = agentX + (Math.random() * 16 - 8);
            g.y = SPRITE_Y - 30 - (Math.random() * 10);
            g.alpha = 0.9;
            
            oc.addChild(g);

            // Velocity vectors: vertical burst (-4 to -7), horizontal spread (-2.5 to 2.5)
            const angle = -Math.PI / 2 + (Math.random() * 1.2 - 0.6); // semi-upward cone
            const speed = 3 + Math.random() * 2;
            const vx = Math.cos(angle) * speed;
            const vy = Math.sin(angle) * speed;

            const life = 1.0 + Math.random() * 0.6; // 1 to 1.6 seconds

            doneParticles.push({
                graphics: g,
                vx,
                vy,
                alpha: 0.9,
                life,
                maxLife: life
            });
        }
    };

    // ── Enemy helpers ─────────────────────────────────────────────────────────

    const clearAgentTimeout = (eid: number) => {
        const timeout = activeTimeoutsRef.current[eid];
        if (timeout) {
            clearTimeout(timeout);
            activeTimeoutsRef.current[eid] = null;
        }
    };

    const spawnSlime = (eid: number, direction: EnemyState['direction']) => {
        const oc  = ocRef.current;
        const tex = texturesRef.current?.slime;
        if (!oc || !tex) return;

        // Clear existing slime if any to prevent leaks
        const existing = enemyStatesRef.current[eid];
        if (existing) {
            oc.removeChild(existing.container);
            existing.container.destroy({ children: true });
        }

        const container   = new PixiContainer();
        const sprite      = new Sprite(tex);
        sprite.width  = SLIME_SIZE;
        sprite.height = SLIME_SIZE;
        sprite.anchor.set(0.5, 1);
        container.addChild(sprite);
        oc.addChild(container);
        enemyStatesRef.current[eid] = { hp: SLIME_HP, direction, hitGate: false, sprite, container };
    };

    const killSlime = (eid: number) => {
        const oc = ocRef.current;
        const es = enemyStatesRef.current[eid];
        if (!es || !oc) return;
        enemyStatesRef.current[eid] = null;

        const { container, direction } = es;
        const startTime = performance.now();
        const dur = 600;

        const animate = (now: number) => {
            if (container.destroyed) return;
            const t = Math.min((now - startTime) / dur, 1);
            container.x += direction === 1 ? 1.5 : -1.5;
            container.y -= 0.5;
            container.alpha = 1 - t;
            container.angle += direction === 1 ? 8 : -8;
            if (t < 1) requestAnimationFrame(animate);
            else { oc.removeChild(container); container.destroy({ children: true }); }
        };
        requestAnimationFrame(animate);

        // Respawn after the kill animation
        clearAgentTimeout(eid);
        const timeout = setTimeout(() => {
            activeTimeoutsRef.current[eid] = null;
            if (AgentAnim.state[eid] === 1) spawnSlime(eid, direction);
        }, 450);
        activeTimeoutsRef.current[eid] = timeout;
    };

    const shakeSlime = (eid: number) => {
        const es = enemyStatesRef.current[eid];
        if (!es) return;
        const { sprite } = es;
        const origX = sprite.x;
        const offsets = [5, -5, 5, -5, 0];
        let si = 0;
        const timer = setInterval(() => {
            if (sprite.destroyed) { clearInterval(timer); return; }
            sprite.x = origX + (offsets[si] ?? 0);
            si++;
            if (si >= offsets.length) { clearInterval(timer); sprite.x = origX; }
        }, 40);
    };

    const spawnDmgNumber = (worldX: number, isCrit: boolean) => {
        const oc = ocRef.current;
        if (!oc) return;
        const value = isCrit
            ? Math.floor(120 + Math.random() * 80)
            : Math.floor(40  + Math.random() * 50);

        let txt = dmgPoolRef.current.pop();
        if (!txt) {
            txt = new Text({ style: new TextStyle({
                fill:       isCrit ? '#facc15' : '#ef4444',
                fontSize:   isCrit ? 12 : 10,
                fontWeight: 'bold',
                fontFamily: 'monospace',
            })});
        }
        txt.text  = isCrit ? `${value} CRIT!` : String(value);
        txt.x     = worldX + (Math.random() * 10 - 5);
        txt.y     = 150;
        txt.alpha = 1;
        oc.addChild(txt);
        activeDmgTextsRef.current.push(txt);

        const startY    = txt.y;
        const startTime = performance.now();
        const dmgAnim   = (now: number) => {
            if (txt!.destroyed) return;
            const t = Math.min((now - startTime) / 800, 1);
            txt!.y     = startY - t * 42;
            txt!.alpha = 1 - t;
            if (t < 1) requestAnimationFrame(dmgAnim);
            else {
                oc.removeChild(txt!);
                dmgPoolRef.current.push(txt!);
                const idx = activeDmgTextsRef.current.indexOf(txt!);
                if (idx !== -1) {
                    activeDmgTextsRef.current.splice(idx, 1);
                }
            }
        };
        requestAnimationFrame(dmgAnim);
    };

    const hitSlime = (eid: number) => {
        const es = enemyStatesRef.current[eid];
        if (!es) return;
        es.hp--;
        const isCrit = Math.random() > 0.6;
        if (es.hp <= 0) {
            killSlime(eid);
        } else {
            shakeSlime(eid);
            const dmgX = Position.x[eid] + (es.direction === 1 ? 16 : -16);
            spawnDmgNumber(dmgX, isCrit);
        }
    };

    const tickCountRef = useRef(0);
    const tickLoggedRef = useRef(false);

    // ── Main tick ─────────────────────────────────────────────────────────────
    useTick((ticker) => {
        const textures = texturesRef.current;
        
        tickCountRef.current++;
        if (!tickLoggedRef.current) {
            tickLoggedRef.current = true;
            console.log('[TaskBarAgent] First tick fired in useTick!', {
                tickerExists: !!ticker,
                deltaTime: ticker?.deltaTime,
                deltaMS: ticker?.deltaMS,
                elapsedMS: ticker?.elapsedMS,
                texturesExists: !!textures,
                agentsCount: agents.length,
            });
        }

        (window as any).__taskbarDebug = {
            tickCount: tickCountRef.current,
            appExists: !!app,
            texturesLoaded: !!textures,
            walkTexCount: textures?.walk?.length ?? 0,
            attackTexCount: textures?.attack?.length ?? 0,
            slimeTexLoaded: !!textures?.slime,
            agentsCount: agents.length,
            eidsCount: eidsRef.current.length,
            firstPositionX: eidsRef.current.length > 0 ? Position.x[eidsRef.current[0]] : null,
            positionsExport: layerHandle.positionsRef.current ? Array.from(layerHandle.positionsRef.current.slice(0, 5)) : [],
            particlesExport: particlesRef.current.filter(Boolean).length,
            tickerType: typeof ticker,
            tickerKeys: ticker ? Object.keys(ticker) : [],
            tickerDeltaTime: ticker?.deltaTime,
            tickerDeltaMS: ticker?.deltaMS,
            tickerElapsedMS: ticker?.elapsedMS,
            firstAgentLastFrameMs: eidsRef.current.length > 0 ? AgentAnim.lastFrameMs[eidsRef.current[0]] : null,
            firstAgentFrameIndex: eidsRef.current.length > 0 ? AgentAnim.frameIndex[eidsRef.current[0]] : null,
        };

        if (!textures) return;

        const { walk: walkTex, attack: attackTex } = textures;
        const eids   = eidsRef.current;
        const dt     = ticker.deltaMS;
        const now    = ticker.lastTime;
        const margin = 20;
        const maxX   = Math.max(100, containerWidthRef.current - 80);

        const posOut = layerHandle.positionsRef.current;
        const atkOut = layerHandle.attackStateRef.current;
        const facOut = layerHandle.facingRef.current;
        const oc     = ocRef.current;

        // Update celebration particles
        const doneParticles = doneParticlesRef.current;
        if (oc) {
            for (let i = doneParticles.length - 1; i >= 0; i--) {
                const p = doneParticles[i];
                p.graphics.x += p.vx * (dt / 16.666);
                p.graphics.y += p.vy * (dt / 16.666);
                p.vy += 0.15 * (dt / 16.666); // gravity
                p.graphics.alpha = p.alpha * (p.life / p.maxLife);
                p.graphics.scale.set(p.life / p.maxLife);
                p.life -= dt / 1000;
                if (p.life <= 0) {
                    oc.removeChild(p.graphics);
                    p.graphics.destroy();
                    doneParticles.splice(i, 1);
                }
            }
        }

        for (let i = 0; i < eids.length; i++) {
            const eid = eids[i];
            const p   = particlesRef.current[eid];
            if (!p) continue;

            const state  = AgentAnim.state[eid];
            const facing = AgentAnim.facing[eid];

            // ── Done state bounce effect ──────────────────────────────────────
            if (state === 2) {
                const bounceTime = now * 0.015;
                p.y = SPRITE_Y - Math.abs(Math.sin(bounceTime) * 1);
            } else {
                p.y = SPRITE_Y;
            }

            // ── 1. Walk movement ──────────────────────────────────────────────
            if (state === 0) {
                let px      = Position.x[eid];
                const tx    = AgentAnim.targetX[eid];
                const sp    = AgentAnim.speed[eid];
                const dir   = facing === 1 ? 1 : -1;
                px         += dir * sp * dt / 1000;

                const reached = dir === 1 ? px >= tx : px <= tx;
                if (reached) {
                    const newTx  = margin + Math.random() * (maxX - margin);
                    const newDir = newTx > px ? 1 : 0;
                    AgentAnim.targetX[eid] = newTx;
                    AgentAnim.facing[eid]  = newDir;
                    AgentAnim.speed[eid]   = 25 + Math.random() * 25;
                }
                Position.x[eid] = px;
                p.x = px;
            }

            // ── 2. Spawn slime when entering attack state ─────────────────────
            if (state === 1 && !enemyStatesRef.current[eid]) {
                spawnSlime(eid, facing === 1 ? 1 : 0);
            }

            // ── 3. Clear slime when leaving attack state ──────────────────────
            if (state !== 1) {
                const es = enemyStatesRef.current[eid];
                if (es && oc) {
                    oc.removeChild(es.container);
                    es.container.destroy({ children: true });
                    enemyStatesRef.current[eid] = null;
                }
                clearAgentTimeout(eid);
            }

            // ── 4. Frame advance ──────────────────────────────────────────────
            if (state !== 2) {
                const msPerFr = state === 1 ? ATTACK_MS : WALK_MS;
                AgentAnim.lastFrameMs[eid] += dt;
                if (AgentAnim.lastFrameMs[eid] >= msPerFr) {
                    AgentAnim.lastFrameMs[eid] = 0;
                    const frames = state === 1 ? attackTex : walkTex;
                    let fi = (AgentAnim.frameIndex[eid] + 1) % frames.length;
                    AgentAnim.frameIndex[eid] = fi;

                    // Loop-back during attack: reset hit gate
                    if (fi === 0 && state === 1) {
                        const es = enemyStatesRef.current[eid];
                        if (es) es.hitGate = false;
                    }
                }
            }

            // ── 5. Hit at frame 3 during attack ──────────────────────────────
            if (state === 1 && AgentAnim.frameIndex[eid] === HIT_FRAME) {
                const es = enemyStatesRef.current[eid];
                if (es && !es.hitGate) {
                    es.hitGate = true;
                    hitSlime(eid);
                }
            }

            // ── 6. Texture + facing swap ─────────────────────────────────────
            const fi  = AgentAnim.frameIndex[eid];
            const frm = state === 2
                ? walkTex[0]
                : state === 1
                    ? attackTex[Math.min(fi, ATTACK_FRAMES - 1)]
                    : walkTex[Math.min(fi, WALK_FRAMES - 1)];
            if (p.texture !== frm) p.texture = frm;

            const wantScale = AgentAnim.facing[eid] === 0 ? -SPRITE_SCALE : SPRITE_SCALE;
            if (p.scaleX !== wantScale) p.scaleX = wantScale;

            // ── 7. Sync enemy container position ─────────────────────────────
            const es = enemyStatesRef.current[eid];
            if (es?.container) {
                es.container.x = Position.x[eid] + (es.direction === 1 ? 16 : -16);
                es.container.y = SPRITE_Y - 2;
            }

            // ── 7.5 Done state glow ──────────────────────────────────────────
            const bgc = bgcRef.current;
            if (state === 2 && bgc) {
                let glow = doneGlowsRef.current[eid];
                if (!glow) {
                    glow = new PixiContainer();
                    
                    // Feet glow graphics
                    const feetGlow = new Graphics();
                    feetGlow.ellipse(0, 0, 22, 6)
                        .fill({ color: 0x10b981, alpha: 0.15 });
                    feetGlow.ellipse(0, 0, 14, 4)
                        .fill({ color: 0x34d399, alpha: 0.4 });
                    glow.addChild(feetGlow);
                    
                    // Outline silhouette sprite
                    const outline = new Sprite(frm);
                    outline.anchor.set(0.5, 1.0);
                    outline.tint = 0x34d399;
                    outline.filters = [new BlurFilter({ strength: 2, quality: 3 })];
                    glow.addChild(outline);
                    
                    bgc.addChild(glow);
                    doneGlowsRef.current[eid] = glow;
                }
                
                glow.x = p.x;
                glow.y = p.y;
                
                const outlineSprite = glow.children[1] as Sprite;
                if (outlineSprite) {
                    if (outlineSprite.texture !== frm) outlineSprite.texture = frm;
                    outlineSprite.scale.x = (p.scaleX > 0 ? 1.25 : -1.25) * SPRITE_SCALE;
                    outlineSprite.scale.y = 1.25 * SPRITE_SCALE;
                }
                glow.alpha = 0.5 + 0.35 * Math.sin(now * 0.015);
            } else {
                const glow = doneGlowsRef.current[eid];
                if (glow) {
                    if (bgc) bgc.removeChild(glow);
                    glow.destroy({ children: true });
                    doneGlowsRef.current[eid] = null;
                }
            }

            // ── 8. Export positions for HTML overlay ──────────────────────────
            posOut[i] = Position.x[eid];
            atkOut[i] = state;
            facOut[i] = AgentAnim.facing[eid];
        }
    });

    return null; // all drawing is Pixi
}