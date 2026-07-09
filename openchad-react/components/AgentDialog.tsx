import React from 'react';
import { AgentNodeEditor } from '../AgentNodeEditor';
import { usePython } from './usePython';
import { generateIdFromString } from '../index';
import { useDatabaseImpl } from './useDatabase';

export default function AgentDialog({ id, open }: { id: string; open: boolean }) {
    const { pyInvoke } = usePython();

    const useActiveTabId = React.useCallback(() => id, [id]);

    const useTabDatabase = React.useCallback(<T,>(tb: string, options?: { initialValue?: T }) => {
        const hashed = generateIdFromString(id + "/" + tb);
        return useDatabaseImpl<T>(hashed, options);
    }, [id]);

    const useWorkspace = React.useCallback(() => ({ workspace: "global" }), []);

    const useTab = React.useCallback(() => ({ childrenProps: { [id]: { data: { name: "CEO" } } } } as any), [id]);

    if (!open) return null;

    return (
        <div className='pt-10 relative w-full h-full'>
            <AgentNodeEditor
                {...({
                    pyInvoke,
                    useActiveTabId,
                    useTabDatabase,
                    useWorkspace,
                    useTab,
                    tabId: id,
                    appId: id
                } as any)}
            />
        </div>
    );
}
