import { useState, useEffect, useCallback, useRef, memo } from "react";
import { Check, Copy, Plus, Trash2 } from "lucide-react";
import { Checkbox } from "./ui/checkbox";
import { ScrollArea } from "./ui/scroll-area";
import { Table, TableBody, TableCell, TableRow } from "./ui/table";
import { usePython } from "./usePython";
import { formatTaskTime, LucideIcons, TabInfo, deleteTabWithGroupSelection } from "../utils/state";
import { Spinner } from "./ui/spinner";
import clsx from "clsx";
import { useGlobal } from "./useGlobal";
import { useDatabaseImpl } from "./useDatabase";
import { generateIdFromString, useSnapshot, uuidv4 } from "../index";
import { Button } from "./ui";


const truncate = (text: string, length = 50) => {
    if (!text) return "";
    if (text.length <= length) return text;
    return text.slice(0, length) + "...";
};

const TabIcon = memo(({ iconVal }: { iconVal: string | undefined }) => {
    if (
        typeof iconVal === "string" &&
        (iconVal.startsWith("/") ||
            iconVal.startsWith("http") ||
            iconVal.startsWith("data:") ||
            /\.(png|jpg|jpeg|ico|svg|webp)$/i.test(iconVal))
    ) {
        return <img src={iconVal} className="w-5 h-5 object-contain rounded-sm" alt="" />;
    }
    const Icon = (LucideIcons as any)[iconVal as string] || LucideIcons.Compass;
    return <Icon className="w-4 h-4" />;
});

const TabRow = memo((
    { tab, isSelected, onToggle, onOpen, onDelete }: {
        tab: any;
        isSelected: boolean;
        onToggle: (id: string) => void;
        onOpen: (id: string) => void;
        onDelete: (id: string) => void;
    }
) => {
    const [copied, setCopied] = useState(false);

    const handleToggle = useCallback(() => onToggle(tab.id), [tab.id, onToggle]);
    const handleOpen = useCallback(() => onOpen(tab.id), [tab.id, onOpen]);

    const handleCopy = useCallback((e: React.MouseEvent) => {
        e.stopPropagation(); // Prevents triggering any row-level clicks
        navigator.clipboard.writeText(tab.id);
        setCopied(true);
        setTimeout(() => setCopied(false), 750);
    }, [tab.id]);

    const handleDelete = useCallback((e: React.MouseEvent) => {
        e.stopPropagation();
        onDelete(tab.id);
    }, [tab.id, onDelete]);

    return (
        <TableRow className="border-accent/5 hover:bg-accent/5 transition-colors cursor-pointer h-12 group">
            <TableCell className="w-10 cursor-default" onClick={e => e.stopPropagation()}>
                <Checkbox checked={isSelected} onCheckedChange={handleToggle} />
            </TableCell>

            <TableCell onClick={handleOpen} className="w-8 text-xs text-muted-foreground">
                <TabIcon iconVal={tab.icon} />
            </TableCell>

            <TableCell className="max-w-[25px]" onClick={handleOpen} >
                <div className="flex items-center gap-2">
                    <span className="truncate text-xs text-gray-500">{truncate(tab.id) || "-1"}</span>
                    <div onClick={handleCopy}>
                        {copied ? (
                            <Check className="w-3.5 h-3.5 text-green-500 shrink-0" />
                        ) : (
                            <Copy className="w-3.5 h-3.5 shrink-0 text-muted-foreground hover:text-foreground" />
                        )}
                    </div>
                </div>
            </TableCell>
            <TableCell onClick={handleOpen} className="truncate font-medium">
                {truncate(tab.name) || "Unnamed"}

            </TableCell>

            <TableCell onClick={handleOpen} className="text-[11px] text-muted-foreground whitespace-nowrap flex justify-end items-center gap-2 pr-4 h-12">
                <span className="opacity-60">{formatTaskTime(tab.timestamp)}</span>
                <Trash2
                    className="w-4 h-4 hover:text-destructive cursor-pointer opacity-0 group-hover:opacity-100 transition-opacity"
                    onClick={handleDelete}
                />
            </TableCell>
        </TableRow>
    );
});


export default function Agents({
    workspace, isOpen, setOpen, query, openInTab
}: {
    workspace?: string | null;
    isOpen: boolean;
    setOpen: (open: boolean) => void;
    query: string;
    openInTab?: boolean;
}) {
    const { pyInvoke } = usePython();
    const [tabs, setTabs] = useState<any[]>([]);
    const [, setAgentId] = useGlobal<string | null>('agentId', { initialValue: null });
    const [loading, setLoading] = useState(false);
    const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
    const [isAdding, setIsAdding] = useState(false);
    const [newAgentName, setNewAgentName] = useState("");
    // Refs  live values readable from async callbacks without stale closures
    const pageRef = useRef(0);
    const hasMoreRef = useRef(true);
    const loadingRef = useRef(false);
    const tabsRef = useRef<any[]>([]);
    const queryRef = useRef(query);
    const sentinelRef = useRef<HTMLDivElement>(null);
    // Prevents the IntersectionObserver from firing before the first page is loaded
    const initializedRef = useRef(false);
    // Keep refs in sync with latest render values
    tabsRef.current = tabs;
    queryRef.current = query;
    const setLoadingBoth = (val: boolean) => {
        loadingRef.current = val;
        setLoading(val);
    };
    //  Core fetch (no stale-closure risk; reads from refs) 
    const loadTabs = useCallback(async (pageNum: number, reset: boolean) => {
        if (loadingRef.current) return;
        setLoadingBoth(true);
        // Lock the observer out during a reset so it can't race the initial fetch
        if (reset) initializedRef.current = false;
        try {
            const db = workspace ?? "global";
            const limit = 50;
            const offset = pageNum * limit;
            const q = queryRef.current;
            const searchClause = q ? "WHERE metadata LIKE ?" : "";
            const res = await pyInvoke("sqlite", {
                db,
                command: "query",
                sql: `SELECT id, metadata FROM agents ${searchClause} ORDER BY rowid DESC LIMIT ${limit} OFFSET ${offset}`,
                params: q ? [`%${q}%`] : []
            });
            console.warn(res);
            const rows: any[] = res?.data ?? (Array.isArray(res) ? res : []);
            if (!Array.isArray(rows)) return;
            hasMoreRef.current = rows.length === limit;
            const parsed = rows.map((row: any) => {
                try { return { id: row.id, ...JSON.parse(row.metadata) }; }
                catch { return { id: row.id, title: "Unknown" }; }
            });
            setTabs(prev => reset ? parsed : [...prev, ...parsed]);
            // Unlock the observer only after the first page has settled
            if (reset) initializedRef.current = true;
        } catch (e) {
            console.error(e);
        } finally {
            setLoadingBoth(false);
        }
    }, [workspace, pyInvoke]);
    //  Debounced reset on query / open change 
    useEffect(() => {
        if (!isOpen) return;
        const timer = setTimeout(() => {
            pageRef.current = 0;
            hasMoreRef.current = true;
            loadTabs(0, true);
        }, 300);
        return () => clearTimeout(timer);
    }, [isOpen, query, loadTabs]);
    //  IntersectionObserver sentinel  fires the instant the bottom div enters view
    // Far more reliable than scroll events: works inside any overflow container,
    // no stale closures, no throttle hacks needed.
    useEffect(() => {
        const sentinel = sentinelRef.current;
        if (!sentinel) return;
        const observer = new IntersectionObserver(
            ([entry]) => {
                if (entry.isIntersecting && !loadingRef.current && hasMoreRef.current && initializedRef.current) {
                    pageRef.current += 1;
                    loadTabs(pageRef.current, false);
                }
            },
            { threshold: 0 }
        );
        observer.observe(sentinel);
        return () => observer.disconnect();
    }, [loadTabs]);
    //  Selection helpers 
    const toggleSelect = useCallback((id: string) => {
        setSelectedIds(prev => {
            const next = new Set(prev);
            next.has(id) ? next.delete(id) : next.add(id);
            return next;
        });
    }, []);
    const toggleSelectAll = useCallback(() => {
        setSelectedIds(prev =>
            prev.size === tabsRef.current.length && tabsRef.current.length > 0
                ? new Set()
                : new Set(tabsRef.current.map((t: any) => t.id))
        );
    }, []);
    //  Delete 
    const handleDelete = useCallback(async (id?: string) => {
        const ids = id ? [id] : Array.from(selectedIds);
        if (ids.length === 0) return;
        try {
            const db = workspace ?? "global";
            const placeholders = ids.map(() => "?").join(",");
            await pyInvoke("sqlite", {
                db,
                command: "execute",
                sql: `DELETE FROM agents WHERE id IN (${placeholders})`,
                params: ids
            });
            await pyInvoke('emit', {
                name: 'agents-update',
                payload: {}
            });
            setSelectedIds(prev => {
                const next = new Set(prev);
                ids.forEach(uuid => {
                    next.delete(uuid);
                    (async () => { await deleteTabWithGroupSelection(uuid); })();
                });
                return next;
            });
            pageRef.current = 0;
            hasMoreRef.current = true;
            loadTabs(0, true);
        } catch (e) {
            console.error(e);
        }
    }, [selectedIds, workspace, pyInvoke, loadTabs]);
    //  Open selected / open single 
    const openTab = (id: string) => {
        const tab = tabsRef.current.find((t: any) => t.id === id);
        if (tab) {
            if (openInTab) {
                setShowDialog(false)
                setTaskDialog(false)
            } else {
                setAgentId(tab.id)
            }
        }
    };
    const handleOpenId = useCallback((id: string) => {
        openTab(id);
        setOpen(false);
    }, [setOpen]);
    const handleDeleteRow = useCallback((id: string) => handleDelete(id), [handleDelete]);
    const handleDeleteSelected = useCallback(() => handleDelete(), [handleDelete]);
    //  Render 
    const allSelected = tabs.length > 0 && selectedIds.size === tabs.length;
    const isEmpty = tabs.length === 0;
    const [, setShowDialog] = useGlobal('showAgentsDialog', { initialValue: false })
    const [, setTaskDialog] = useGlobal('overlay-create-task', { initialValue: false })

    const resetAddForm = useCallback(() => {
        setIsAdding(false);
        setNewAgentName("");
    }, []);

    const handleAddAgent = useCallback(() => {
        const name = newAgentName.trim();
        if (!name) return;

        (async () => {
            const id = uuidv4();
            await pyInvoke("sqlite", {
                db: workspace ?? "global",
                command: "execute",
                sql: `CREATE TABLE IF NOT EXISTS agents (
                                                    id    TEXT PRIMARY KEY,
                                                    metadata TEXT
                                                )`,
                params: []
            });
            await pyInvoke('sqlite', {
                db: workspace ?? "global",
                command: "execute",
                sql: `INSERT OR REPLACE INTO agents (id, metadata) VALUES (?, ?)`,
                params: [id, JSON.stringify({ name: name, icon: 'Drama', timestamp: Date.now() })],
            })
            await pyInvoke('emit', {
                name: 'agents-update',
                payload: {}
            });
            setShowDialog(false)
            setTaskDialog(false)
            setAgentId(id)
        })()

        resetAddForm();
    }, [newAgentName, workspace, resetAddForm]);

    const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
        if (e.key === 'Enter') handleAddAgent();
        else if (e.key === 'Escape') resetAddForm();
    }, [handleAddAgent, resetAddForm]);

    return (
        <>
            <div className="flex justify-center items-center w-[97.5%] mx-auto px-2">
                <div className="w-6">
                    <Checkbox checked={allSelected} onCheckedChange={toggleSelectAll} />
                </div>
                <div className="flex-1" />
                {!isAdding && (
                    <Button variant="secondary" className="flex items-center justify-center" size="sm" onClick={() => setIsAdding(true)}>
                        Add Agent <Plus className="w-6 h-6" />
                    </Button>
                )}
            </div>

            {/* Inline add form */}
            {isAdding && (
                <div className="w-[97.5%] mx-auto px-2 py-2 flex flex-col gap-2 border-t border-accent/10">
                    <div className="flex flex-col gap-1">
                        <label className="text-xs text-muted-foreground font-medium">Name</label>
                        <input
                            type="text"
                            placeholder="Agent name..."
                            value={newAgentName}
                            onChange={e => setNewAgentName(e.target.value)}
                            onKeyDown={handleKeyDown}
                            className="w-full px-2 py-1 text-xs rounded border outline-none bg-accent/5 border-accent/20 text-foreground placeholder:text-muted-foreground focus:border-accent/40"
                            autoFocus
                        />
                    </div>
                    <div className="flex justify-end gap-2">
                        <Button variant="ghost" size="sm" onClick={resetAddForm}>Cancel</Button>
                        <Button variant="secondary" size="sm" onClick={handleAddAgent}>Add</Button>
                    </div>
                </div>
            )}

            <ScrollArea
                className="flex-1 -mx-6 w-[97.5%] mx-auto border-t border-b border-[hsl(var(--chat-border))]"
            >
                <Table>
                    <TableBody>
                        {isEmpty ? (
                            <TableRow>
                                <TableCell colSpan={4} className="h-12 text-center text-muted-foreground text-xs">
                                    <div className="flex items-center justify-center gap-2">
                                        {loading
                                            ? <><Spinner /><span>Searching...</span></>
                                            : <>No results</>}
                                    </div>
                                </TableCell>
                            </TableRow>
                        ) : (
                            tabs.map(tab => (
                                <TabRow
                                    key={tab.id}
                                    tab={tab}
                                    isSelected={selectedIds.has(tab.id)}
                                    onToggle={toggleSelect}
                                    onOpen={handleOpenId}
                                    onDelete={handleDeleteRow}
                                />
                            ))
                        )}
                    </TableBody>
                </Table>
                {/* Sentinel: IntersectionObserver watches this  triggers next-page load */}
                <div ref={sentinelRef} className="h-px" />
                {/* Bottom loading indicator for subsequent pages */}
                {loading && tabs.length > 0 && (
                    <div className="flex justify-center items-center gap-2 py-3 text-xs text-muted-foreground">
                        <Spinner />
                        <span>Loading more...</span>
                    </div>
                )}
            </ScrollArea>
            <div className={clsx(
                selectedIds.size > 0 ? "flex justify-center items-center " : "hidden",
                "relative transform translate-y-[-6px] px-4"
            )}>
                <span>{selectedIds.size} Selected</span>
                <div className="flex-1 flex justify-end gap-2">
                    <button onClick={handleDeleteSelected} className="p-2 border border-[hsl(var(--chat-border))] rounded-full w-20">Delete</button>
                </div>
            </div>
        </>
    );
}