import React, { useState, useEffect, useContext } from 'react';
import { Check } from 'lucide-react';
import { OverlayAppIdContext } from './utils';
import { useDatabaseImpl } from './components/useDatabase';

interface TodoItem {
    id: string;
    text: string;
    completed: boolean;
}

function parseMarkdown(md: string): { title: string; items: TodoItem[] } {
    const safeContent = typeof md === 'string' ? md : (md ? String(md) : '');
    const lines = safeContent.split('\n');
    let title = 'To-Do List';
    const items: TodoItem[] = [];

    lines.forEach((line, idx) => {
        const trimmed = line.trim();
        if (!trimmed) return;

        // Check for Markdown Title header: # Title
        if (trimmed.startsWith('# ')) {
            title = trimmed.replace('# ', '').trim();
            return;
        }

        // Check for checklists: - [ ] Task, - [x] Task, [ ] Task, [x] Task
        const checkboxRegex = /^(?:-\s*)?\[([ xX])\]\s*(.*)$/;
        const match = trimmed.match(checkboxRegex);

        if (match) {
            const completed = match[1].toLowerCase() === 'x';
            const text = match[2].trim();
            if (text) {
                items.push({
                    id: `item-${idx}`,
                    text,
                    completed,
                });
            }
        } else {
            // If it's a plain line (with or without bullet point prefix), treat as unchecked task
            const plainText = trimmed.replace(/^-\s*/, '').trim();
            if (plainText) {
                items.push({
                    id: `item-${idx}`,
                    text: plainText,
                    completed: false,
                });
            }
        }
    });

    return { title, items };
}

function serializeMarkdown(title: string, items: TodoItem[]): string {
    let md = `# ${title}\n`;
    items.forEach(item => {
        md += `- [${item.completed ? 'x' : ' '}] ${item.text}\n`;
    });
    return md;
}

export function createTodoListApp(content: any): React.ComponentType<any> {
    const TodoListApp = React.memo(({ data, onUpdateData }: { data?: any; onUpdateData?: (d: any) => void }) => {
        const initialMd = data || (typeof content === 'string' ? content : (content ? String(content) : ''));
        const appId = useContext(OverlayAppIdContext);

        // Internal state of parsed title and items
        const [state, setState] = useState(() => parseMarkdown(initialMd));

        // Persist completion states: Record<itemText, boolean>
        const [completionMap, setCompletionMap, { ready }] = useDatabaseImpl<Record<string, boolean>>(
            `todo-completion-${appId}`,
            { initialValue: {} }
        );

        // Sync local state when external data/content changes (e.g. from editor)
        useEffect(() => {
            setState(parseMarkdown(initialMd));
        }, [initialMd]);

        // Restore saved completion states once DB is ready
        useEffect(() => {
            if (!ready || !completionMap || Object.keys(completionMap).length === 0) return;
            setState(prev => ({
                ...prev,
                items: prev.items.map(item => ({
                    ...item,
                    completed: completionMap[item.text] ?? item.completed,
                }))
            }));
        // eslint-disable-next-line react-hooks/exhaustive-deps
        }, [ready]);

        const toggleItem = (itemId: string) => {
            const updatedItems = state.items.map(item => {
                if (item.id === itemId) {
                    return { ...item, completed: !item.completed };
                }
                return item;
            });
            const newState = { ...state, items: updatedItems };
            setState(newState);

            // Persist completion map keyed by item text (stable across data reloads)
            const newMap: Record<string, boolean> = {};
            updatedItems.forEach(item => { newMap[item.text] = item.completed; });
            setCompletionMap(newMap);

            if (onUpdateData) {
                const serialized = serializeMarkdown(newState.title, newState.items);
                onUpdateData(serialized);
            }
        };

        const completedCount = state.items.filter(i => i.completed).length;

        return (
            <div
                data-tauri-cursor-region="true"
                style={{
                    width: 250,
                    minHeight: 180,
                    maxHeight: 380,
                    background: 'rgba(30, 31, 40, 0.97)',
                    borderRadius: 16,
                    border: '1px solid rgba(63, 63, 70, 0.6)', // zinc-700 border
                    display: 'flex',
                    flexDirection: 'column',
                    overflow: 'hidden',
                    boxShadow: '0 8px 30px rgba(0, 0, 0, 0.5)',
                    fontFamily: "'Inter', system-ui, sans-serif",
                }}
            >
                {/* Header */}
                <div
                    style={{
                        padding: '12px 14px',
                        borderBottom: '1px solid rgba(63, 63, 70, 0.4)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                    }}
                    data-tauri-cursor-region="true"
                >
                    <span style={{ fontSize: 13, fontWeight: 600, color: '#f4f4f5', letterSpacing: '0.01em' }}>
                        {state.title}
                    </span>
                    <span style={{ fontSize: 10, color: '#a1a1aa', fontWeight: 500, background: 'rgba(255, 255, 255, 0.04)', padding: '1.5px 5.5px', borderRadius: 10 }}>
                        {completedCount}/{state.items.length}
                    </span>
                </div>

                {/* Items List */}
                <div
                    style={{
                        flex: 1,
                        overflowY: 'auto',
                        padding: '12px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 7,
                    }}
                >
                    {state.items.length === 0 ? (
                        <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#71717a', fontSize: 11, fontStyle: 'italic', padding: '20px 0' }}>
                            Empty list
                        </div>
                    ) : (
                        state.items.map(item => (
                            <div
                                key={item.id}
                                onClick={() => toggleItem(item.id)}
                                style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: 8,
                                    padding: '6px 8px',
                                    borderRadius: 6,
                                    background: 'rgba(255, 255, 255, 0.01)',
                                    cursor: 'pointer',
                                    transition: 'background 0.2s, transform 0.1s',
                                }}
                                onMouseEnter={e => {
                                    e.currentTarget.style.background = 'rgba(255, 255, 255, 0.05)';
                                }}
                                onMouseLeave={e => {
                                    e.currentTarget.style.background = 'rgba(255, 255, 255, 0.01)';
                                }}
                            >
                                <div
                                    style={{
                                        width: 15,
                                        height: 15,
                                        borderRadius: 4,
                                        border: `1.5px solid ${item.completed ? '#10b981' : '#52525b'}`,
                                        background: item.completed ? '#10b981' : 'transparent',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        color: '#fff',
                                        flexShrink: 0,
                                        transition: 'background 0.2s, border-color 0.2s',
                                    }}
                                >
                                    {item.completed && <Check size={9} strokeWidth={3.5} />}
                                </div>
                                <span
                                    style={{
                                        fontSize: 11.5,
                                        color: item.completed ? '#71717a' : '#e4e4e7',
                                        textDecoration: item.completed ? 'line-through' : 'none',
                                        wordBreak: 'break-all',
                                        transition: 'color 0.2s',
                                    }}
                                >
                                    {item.text}
                                </span>
                            </div>
                        ))
                    )}
                </div>
            </div>
        );
    });

    TodoListApp.displayName = 'TodoListApp';
    return TodoListApp;
}

export function normalizeTodoListMarkdown(md: string): string {
    const { title, items } = parseMarkdown(md);
    return serializeMarkdown(title, items);
}
