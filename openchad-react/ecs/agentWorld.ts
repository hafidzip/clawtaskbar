/**
 * agentWorld.ts — bitecs v0.4 world + components
 *
 * In bitecs v0.4, components are plain TypedArray objects passed into
 * createWorld({ components: {...} }).  No defineComponent / Types needed.
 */
import { createWorld } from 'bitecs';

const MAX_AGENTS = 100000; // safe capacity for HMR runs and high agent counts

export const world = createWorld({
    components: {
        /** 1-D position along the taskbar (y is always fixed) */
        Position: {
            x: new Float32Array(MAX_AGENTS),
        },

        /**
         * Animation + movement state.
         *   state:  0=walk  1=attack  2=done
         *   facing: 0=left  1=right
         */
        AgentAnim: {
            frameIndex:  new Uint8Array(MAX_AGENTS),
            lastFrameMs: new Float32Array(MAX_AGENTS),
            state:       new Uint8Array(MAX_AGENTS),
            facing:      new Uint8Array(MAX_AGENTS),
            targetX:     new Float32Array(MAX_AGENTS),
            speed:       new Float32Array(MAX_AGENTS),
        },

        /** Index into the external JS agents array (for name/id/query lookup) */
        AgentMeta: {
            agentIdx: new Uint16Array(MAX_AGENTS),
        },

        /** Tag component — presence alone means "currently streaming" */
        IsStreaming: {},
    },
});

export const { Position, AgentAnim, AgentMeta, IsStreaming } = world.components;
