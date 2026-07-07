import { addEntity, addComponent } from 'bitecs';
import { world, Position, AgentAnim, AgentMeta } from './agentWorld';

/**
 * Spawns one agent ECS entity.
 *
 * @param x        initial x position (px from left of container)
 * @param targetX  first walk target x
 * @param state    0=walk  1=attack  2=done
 * @param agentIdx index into the external JS agents array
 * @param speed    walk speed in px/s
 */
export function spawnAgent(
    x: number,
    targetX: number,
    state: 0 | 1 | 2,
    agentIdx: number,
    speed: number,
): number {
    const eid = addEntity(world);

    addComponent(world, eid, Position);
    addComponent(world, eid, AgentAnim);
    addComponent(world, eid, AgentMeta);

    Position.x[eid] = x;

    AgentAnim.frameIndex[eid]  = Math.floor(Math.random() * 8); // stagger startup frames
    AgentAnim.lastFrameMs[eid] = 0;
    AgentAnim.state[eid]       = state;
    AgentAnim.facing[eid]      = targetX > x ? 1 : 0;
    AgentAnim.targetX[eid]     = targetX;
    AgentAnim.speed[eid]       = speed;

    AgentMeta.agentIdx[eid] = agentIdx;

    return eid;
}
