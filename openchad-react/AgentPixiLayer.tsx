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
const SPRITE_SCALE  = 0.1;  // render at 44 CSS px
const SPRITE_Y      = 120;    // bottom of sprite within 48px canvas (anchorY=1)

const SLIME_SIZE    = 16;
const SLIME_HP      = 3;
const HIT_FRAME     = 3;

// ─── Public types ─────────────────────────────────────────────────────────────

export interface AgentRecord {
    id?:    string | null;
    name?:  string | null;
    agent?: string;
    query?: string;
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
    onAgentClick:   (idx: number) => void;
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

async function buildTextureAtlas(): Promise<Textures> {
    const walkUrls   = Array.from({ length: WALK_FRAMES },   (_, i) => `/villager/walk/${i + 1}.png`);
    const attackUrls = Array.from({ length: ATTACK_FRAMES }, (_, i) => `/villager/attack/${i + 1}.png`);
    
    const [walkImgs, attackImgs, slimeImg] = await Promise.all([
        Promise.all(walkUrls.map(loadImage)),
        Promise.all(attackUrls.map(loadImage)),
        loadImage('/enemies/slime.png'),
    ]);

    let totalWidth = 0;
    let maxHeight = 0;

    for (const img of walkImgs) {
        totalWidth += img.width;
        maxHeight = Math.max(maxHeight, img.height);
    }
    for (const img of attackImgs) {
        totalWidth += img.width;
        maxHeight = Math.max(maxHeight, img.height);
    }
    totalWidth += slimeImg.width;
    maxHeight = Math.max(maxHeight, slimeImg.height);

    const canvas = document.createElement('canvas');
    canvas.width = totalWidth;
    canvas.height = maxHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Failed to get 2D canvas context for atlas baking');

    const rects: { x: number; y: number; w: number; h: number }[] = [];
    let currentX = 0;

    for (const img of walkImgs) {
        ctx.drawImage(img, currentX, 0);
        rects.push({ x: currentX, y: 0, w: img.width, h: img.height });
        currentX += img.width;
    }
    const walkOffsetCount = walkImgs.length;

    for (const img of attackImgs) {
        ctx.drawImage(img, currentX, 0);
        rects.push({ x: currentX, y: 0, w: img.width, h: img.height });
        currentX += img.width;
    }
    const attackOffsetCount = walkOffsetCount + attackImgs.length;

    ctx.drawImage(slimeImg, currentX, 0);
    rects.push({ x: currentX, y: 0, w: slimeImg.width, h: slimeImg.height });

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
    onAgentClick,
}: Props) {
    const { app } = useApplication();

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
    // Damage number text pool
    const dmgPoolRef      = useRef<Text[]>([]);

    // Pixi scene refs
    const pcRef = useRef<ParticleContainer | null>(null);  // agent sprites
    const ocRef = useRef<PixiContainer | null>(null);      // enemy overlay

    // ── Setup: containers + asset loading ────────────────────────────────────
    useEffect(() => {
        if (!app) return;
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
        const onPointerDown = (e: any) => {
            if (e.button !== 0) return;
            const eids = eidsRef.current;
            let closestIdx = -1;
            let closestDist = 30; // px threshold
            for (let i = 0; i < eids.length; i++) {
                const eid = eids[i];
                const dist = Math.abs(Position.x[eid] - e.globalX);
                if (dist < closestDist) { closestDist = dist; closestIdx = i; }
            }
            if (closestIdx !== -1) onAgentClick(closestIdx);
        };
        app.stage.on('pointerdown', onPointerDown);

        buildTextureAtlas().then(tex => {
            console.log('[TaskBarAgent] Textures loaded successfully:', tex);
            texturesRef.current = tex;
            setTextures(tex);
        }).catch(err => {
            console.error('[TaskBarAgent] Failed to load textures:', err);
        });

        return () => {
            app.stage.off('pointerdown', onPointerDown);
            app.stage.removeChild(pc);
            app.stage.removeChild(oc);
            pc.destroy({ children: true });
            oc.destroy({ children: true });

            // Clear all active timeouts
            // eslint-disable-next-line react-hooks/exhaustive-deps
            Object.values(activeTimeoutsRef.current).forEach(timeout => {
                if (timeout) clearTimeout(timeout);
            });
            activeTimeoutsRef.current = {};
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

    // ── Sync streaming set → ECS IsStreaming tag ──────────────────────────────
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
            } else if (!shouldStream && isStream) {
                removeComponent(world, eid, IsStreaming);
                AgentAnim.state[eid] = 0;
            }
        }
    }, [streamingSet, agents]);

    // ── Spawn / replace particles when agents or textures change ─────────────
    useEffect(() => {
        if (!textures) return;
        const pc  = pcRef.current;
        const oc  = ocRef.current;
        if (!pc || !oc) return;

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

        // Resize shared output arrays
        layerHandle.positionsRef.current   = new Float32Array(agents.length);
        layerHandle.attackStateRef.current = new Uint8Array(agents.length);
        layerHandle.facingRef.current      = new Uint8Array(agents.length);

    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [agents, containerWidth, textures]);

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
        txt.y     = 100;
        txt.alpha = 1;
        oc.addChild(txt);

        const startY    = txt.y;
        const startTime = performance.now();
        const dmgAnim   = (now: number) => {
            if (txt!.destroyed) return;
            const t = Math.min((now - startTime) / 800, 1);
            txt!.y     = startY - t * 42;
            txt!.alpha = 1 - t;
            if (t < 1) requestAnimationFrame(dmgAnim);
            else { oc.removeChild(txt!); dmgPoolRef.current.push(txt!); }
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
            const dmgX = Position.x[eid] + (es.direction === 1 ? 38 : -14);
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

        for (let i = 0; i < eids.length; i++) {
            const eid = eids[i];
            const p   = particlesRef.current[eid];
            if (!p) continue;

            const state  = AgentAnim.state[eid];
            const facing = AgentAnim.facing[eid];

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

            // ── 8. Export positions for HTML overlay ──────────────────────────
            posOut[i] = Position.x[eid];
            atkOut[i] = state;
            facOut[i] = AgentAnim.facing[eid];
        }
    });

    return null; // all drawing is Pixi
}