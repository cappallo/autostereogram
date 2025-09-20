import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PUZZLE_SOURCES } from "@/lib/constants";
import {
  ResponsiveContainer,
  BarChart as RBarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  LineChart,
  Line,
  Legend
} from "recharts";



// Fetch helper with status check

interface StatsDialogProps {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  selfId: string;
}

type Solve = {
  id: string;
  source: string;
  date: string; // YYYY-MM-DD
  seconds: number;
  at: number; // epoch ms
  user_id?: string | null;
  name?: string;
  participants?: Array<{ id: string; name?: string; color?: string | null }>;
};

function fmtMin(sec: number) { return (sec / 60); }
function round1(n: number) { return Math.round(n * 10) / 10; }
function median(nums: number[]) { if (!nums.length) return 0; const s = nums.slice().sort((a,b)=>a-b); const m = Math.floor(s.length/2); return s.length%2? s[m] : (s[m-1]+s[m])/2; }
function pct(nums: number[], p: number) { if (!nums.length) return 0; const s = nums.slice().sort((a,b)=>a-b); const i = Math.max(0, Math.min(s.length-1, Math.floor((p/100)*(s.length-1)))); return s[i]; }
const DOW_LABELS = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"]; // 0..6
const DOW_ORDER = [1,2,3,4,5,6,0]; // Mon..Sun for display

// fetchJSON with status check (overload)
async function fetchJSONChecked(url: string) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export function StatsDialog({ open, onOpenChange, selfId }: StatsDialogProps) {
  const [scope, setScope] = useState<"global" | "team" | "solo">("global");
  const [allSolves, setAllSolves] = useState<Solve[]>([]);
  const [mySolves, setMySolves] = useState<Solve[]>([]);
  const [selectedSource, setSelectedSource] = useState<string>('all');
  const [selectedDow, setSelectedDow] = useState<string>('all'); // 'all' | '0'..'6'
  const [view, setView] = useState<"day" | "source" | "both" | "trend">("day");

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    (async () => {
      try {
        const [globalRes, myRes] = await Promise.all([
          fetchJSONChecked('/api/solves'),
          selfId ? fetchJSONChecked(`/api/solves?user_id=${encodeURIComponent(selfId)}`) : Promise.resolve({ solves: [] })
        ]);
        if (cancelled) return;
        setAllSolves((globalRes.solves || []) as Solve[]);
        setMySolves((myRes.solves || []) as Solve[]);
      } catch {
        if (!cancelled) {
          setAllSolves([]);
          setMySolves([]);
        }
      }
    })();
    return () => { cancelled = true; };
  }, [open, selfId]);

  // Pool of solves based on scope
  const scopeSolves = useMemo(() => {
    if (scope === 'global') return allSolves;
    // Filter mySolves into team vs solo based on participants metadata
    const withParticipants = (mySolves || []) as Array<Solve & { participants?: Array<{ id: string }> }>;
    if (scope === 'team') {
      return withParticipants.filter(s => {
        const parts = s.participants || [];
        return parts.length > 1 && parts.some(p => p.id === selfId);
      });
    }
    // solo
    return withParticipants.filter(s => {
      const parts = s.participants || [];
      if (parts.length === 1) return parts[0].id === selfId;
      // Fallback for older rows without participants info
      if (!parts.length && s.user_id) return s.user_id === selfId;
      return false;
    });
  }, [scope, allSolves, mySolves, selfId]);

  const solves = scopeSolves;
  const usableSolves = useMemo(() => solves.filter(s => (s.seconds ?? 0) >= 5), [solves]);

  // Source options
  const sourceOptions = useMemo(() => {
    const uniqueSources = [...new Set(solves.map(r => r.source))];
    return [
      { value: 'all', label: 'All Sources' },
      ...uniqueSources.map(source => ({ value: source, label: PUZZLE_SOURCES.find(ps => ps.value === source)?.label || source }))
    ];
  }, [solves]);

  const filtered = useMemo(() => {
    const bySource = selectedSource === 'all' ? usableSolves : usableSolves.filter(s => s.source === selectedSource);
    if (selectedDow === 'all') return bySource;
    const dowNum = Number(selectedDow);
    return bySource.filter(r => {
      if (!r.date) return false;
      const [Y,M,D] = r.date.split('-').map(Number);
      return new Date(Y, M-1, D).getDay() === dowNum;
    });
  }, [usableSolves, selectedSource, selectedDow]);

  // Summary stats for current filter
  const summary = useMemo(() => {
    const secs = filtered.map(s => s.seconds).filter(Boolean);
    if (!secs.length) return { count: 0, avg: 0, med: 0, best: 0, p90: 0 };
    return {
      count: secs.length,
      avg: secs.reduce((a,b)=>a+b,0) / secs.length,
      med: median(secs),
      best: Math.min(...secs),
      p90: pct(secs, 90)
    };
  }, [filtered]);

  // By Day of Week (using puzzle date’s DOW)
  const byDow = useMemo(() => {
    const data = new Map<number, { count: number; total: number; best: number }>();
    for (const r of (selectedSource === 'all' ? usableSolves : usableSolves.filter(s => s.source === selectedSource))) {
      if (!r.date) continue;
      const [Y,M,D] = r.date.split('-').map(Number);
      const dow = new Date(Y, M-1, D).getDay();
      const v = data.get(dow) || { count: 0, total: 0, best: Infinity };
      v.count += 1; v.total += r.seconds || 0; v.best = Math.min(v.best, r.seconds || Infinity);
      data.set(dow, v);
    }
    return DOW_ORDER.map(dow => {
      const v = data.get(dow) || { count: 0, total: 0, best: Infinity };
      return { dow, label: DOW_LABELS[dow], avgMin: v.count ? fmtMin(v.total / v.count) : 0, bestMin: v.best===Infinity?0:fmtMin(v.best), count: v.count };
    });
  }, [usableSolves, selectedSource]);

  // By Source
  const bySource = useMemo(() => {
    const pool = selectedDow === 'all' ? usableSolves : filtered; // if DOW selected, use filtered
    const map = new Map<string, { count:number; total:number; best:number }>();
    for (const r of pool) {
      const v = map.get(r.source) || { count: 0, total: 0, best: Infinity };
      v.count += 1; v.total += r.seconds || 0; v.best = Math.min(v.best, r.seconds || Infinity);
      map.set(r.source, v);
    }
    return [...map.entries()].map(([src, v]) => ({
      source: src,
      label: PUZZLE_SOURCES.find(ps => ps.value === src)?.label || src,
      avgMin: v.count? fmtMin(v.total/v.count) : 0,
      bestMin: v.best===Infinity?0:fmtMin(v.best),
      count: v.count
    })).sort((a,b)=>a.label.localeCompare(b.label));
  }, [usableSolves, filtered, selectedDow]);

  // Source x DOW matrix (avg minutes)
  const bothMatrix = useMemo(() => {
    const map = new Map<string, Map<number, number[]>>(); // source -> dow -> [secs]
    for (const r of usableSolves) {
      if (selectedSource !== 'all' && r.source !== selectedSource) continue;
      if (!r.date) continue;
      const [Y,M,D] = r.date.split('-').map(Number);
      const dow = new Date(Y, M-1, D).getDay();
      if (selectedDow !== 'all' && Number(selectedDow) !== dow) continue;
      const m = map.get(r.source) || new Map<number, number[]>();
      const arr = m.get(dow) || [];
      arr.push(r.seconds || 0);
      m.set(dow, arr);
      map.set(r.source, m);
    }
    const sources = [...map.keys()].sort((a,b)=> (PUZZLE_SOURCES.find(ps=>ps.value===a)?.label||a).localeCompare(PUZZLE_SOURCES.find(ps=>ps.value===b)?.label||b));
    const rows = sources.map(src => {
      const pretty = PUZZLE_SOURCES.find(ps => ps.value === src)?.label || src;
      const m = map.get(src)!;
      const cells = DOW_ORDER.map(dow => {
        const arr = m.get(dow) || [];
        const avgMin = arr.length ? fmtMin(arr.reduce((a,b)=>a+b,0)/arr.length) : 0;
        return { dow, avgMin, count: arr.length };
      });
      return { source: src, label: pretty, cells };
    });
    const max = Math.max(0, ...rows.flatMap(r => r.cells.map(c => c.avgMin)));
    return { rows, max };
  }, [usableSolves, selectedSource, selectedDow]);

  // Trend: average minutes per solve-day (by real solved time) with moving averages
  type TrendPoint = { day: string; avgMin: number; ma5?: number; ma25?: number };

  const trendData = useMemo(() => {
    const pool = usableSolves.filter(r => (selectedSource === 'all' ? true : r.source === selectedSource)).filter(r => {
      if (selectedDow === 'all') return true;
      if (!r.date) return false;
      const [Y,M,D] = r.date.split('-').map(Number);
      return new Date(Y, M-1, D).getDay() === Number(selectedDow);
    });
    // Build per-solve time series ordered by actual solve time
    const out: TrendPoint[] = pool
      .map(r => ({
        day: (() => { const d = new Date(r.at || 0); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; })(),
        avgMin: fmtMin(r.seconds || 0),
      }))
      .sort((a,b)=> a.day.localeCompare(b.day));

    // Compute moving averages (trailing) and stretch across full period
    const addMA = (window: number, key: keyof Pick<TrendPoint, 'ma5' | 'ma25'>) => {
      if (out.length === 0) return;
      let sum = 0;
      for (let i = 0; i < out.length; i++) {
        sum += out[i].avgMin;
        if (i >= window) sum -= out[i - window].avgMin;
        const denom = Math.min(window, i + 1);
        out[i][key] = sum / denom;
      }
    };
    addMA(5, 'ma5');
    addMA(25, 'ma25');
    return out;
  }, [usableSolves, selectedSource, selectedDow]);

  const axisTick = { fill: 'var(--color-muted-foreground)', fontSize: 12 } as const;
  const axisStroke = 'var(--color-border)';
  const barFill1 = 'var(--color-chart-2)';
  const barFill2 = 'var(--color-chart-4)';
  const lineStroke1 = 'var(--color-chart-1)';
  const COLOR_FOREGROUND = 'var(--color-foreground)';
  const COLOR_BORDER = 'var(--color-border)';
  const COLOR_CARD = 'var(--color-card)';
  const tooltipLabelStyle = { color: COLOR_FOREGROUND } as const;
  const tooltipContentStyle = { background: COLOR_CARD, border: `1px solid ${COLOR_BORDER}`, color: COLOR_FOREGROUND } as const;

  const handleScopeChange = (value: string) => {
    if (value === 'global' || value === 'team' || value === 'solo') {
      setScope(value);
    }
  };

  const handleViewChange = (value: string) => {
    if (value === 'day' || value === 'source' || value === 'both' || value === 'trend') {
      setView(value);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-6xl w-[min(92vw,1120px)] max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-2xl font-bold text-center">Stats</DialogTitle>
        </DialogHeader>

        {/* Scope + Filters */}
        <div className="flex flex-col gap-4 items-center">
          <Tabs value={scope} onValueChange={handleScopeChange} className="w-full max-w-3xl">
            <TabsList className="grid grid-cols-3 w-full">
              <TabsTrigger value="global">Global</TabsTrigger>
              <TabsTrigger value="team">Team</TabsTrigger>
              <TabsTrigger value="solo">Solo</TabsTrigger>
            </TabsList>
          </Tabs>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 w-full max-w-5xl">
            <div>
              <label className="text-xs text-muted-foreground block mb-1">Source</label>
              <Select value={selectedSource} onValueChange={setSelectedSource}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="All Sources" />
                </SelectTrigger>
                <SelectContent>
                  {sourceOptions.map(o => (
                    <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div>
              <label className="text-xs text-muted-foreground block mb-1">Day of Week</label>
              <Select value={selectedDow} onValueChange={setSelectedDow}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="All Days" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Days</SelectItem>
                  {DOW_ORDER.map(d => (
                    <SelectItem key={d} value={String(d)}>{DOW_LABELS[d]}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div>
              <label className="text-xs text-muted-foreground block mb-1">View</label>
              <Select value={view} onValueChange={handleViewChange}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="day">By Day of Week</SelectItem>
                  <SelectItem value="source">By Source</SelectItem>
                  <SelectItem value="both">By Source × Day</SelectItem>
                  <SelectItem value="trend">Trend (Avg over Time)</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </div>

        {/* KPI Summary */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 max-w-5xl mx-auto mt-4">
          <Card className="py-2 gap-1"><CardHeader className="px-3 py-1"><CardTitle className="text-xs text-muted-foreground">Solves</CardTitle></CardHeader><CardContent className="px-3 py-1 text-2xl font-semibold">{summary.count}</CardContent></Card>
          <Card className="py-2 gap-1"><CardHeader className="px-3 py-1"><CardTitle className="text-xs text-muted-foreground">Avg Time</CardTitle></CardHeader><CardContent className="px-3 py-1 text-2xl font-semibold">{round1(fmtMin(summary.avg))} min</CardContent></Card>
          <Card className="py-2 gap-1"><CardHeader className="px-3 py-1"><CardTitle className="text-xs text-muted-foreground">Median</CardTitle></CardHeader><CardContent className="px-3 py-1 text-2xl font-semibold">{round1(fmtMin(summary.med))} min</CardContent></Card>
          <Card className="py-2 gap-1"><CardHeader className="px-3 py-1"><CardTitle className="text-xs text-muted-foreground">Best</CardTitle></CardHeader><CardContent className="px-3 py-1 text-2xl font-semibold">{round1(fmtMin(summary.best))} min</CardContent></Card>
        </div>

        {/* Charts / Views */}
        <div className="mt-6 max-w-5xl mx-auto">
          {view === 'day' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <Card>
                <CardHeader><CardTitle className="text-base">Average by Day</CardTitle></CardHeader>
                <CardContent className="h-64 px-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <RBarChart data={byDow} margin={{ left: 12, right: 12, top: 8, bottom: 8 }}>
                      <CartesianGrid stroke={axisStroke} strokeDasharray="3 3" opacity={0.4} />
                      <XAxis dataKey="label" tick={axisTick} stroke={axisStroke} />
                      <YAxis width={36} tick={axisTick} stroke={axisStroke} unit="m" />
                      <Tooltip formatter={(v)=>[`${round1(Number(v))} min`, 'Avg']} labelStyle={tooltipLabelStyle} contentStyle={tooltipContentStyle} />
                      <Bar dataKey="avgMin" name="Avg" fill={barFill1} radius={[6,6,0,0]} />
                    </RBarChart>
                  </ResponsiveContainer>
                </CardContent>
              </Card>
              <Card>
                <CardHeader><CardTitle className="text-base">Best by Day</CardTitle></CardHeader>
                <CardContent className="h-64 px-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <RBarChart data={byDow} margin={{ left: 12, right: 12, top: 8, bottom: 8 }}>
                      <CartesianGrid stroke={axisStroke} strokeDasharray="3 3" opacity={0.4} />
                      <XAxis dataKey="label" tick={axisTick} stroke={axisStroke} />
                      <YAxis width={36} tick={axisTick} stroke={axisStroke} unit="m" />
                      <Tooltip formatter={(v)=>[`${round1(Number(v))} min`, 'Best']} labelStyle={tooltipLabelStyle} contentStyle={tooltipContentStyle} />
                      <Bar dataKey="bestMin" name="Best" fill={barFill2} radius={[6,6,0,0]} />
                    </RBarChart>
                  </ResponsiveContainer>
                </CardContent>
              </Card>
            </div>
          )}

          {view === 'source' && (
            <div className="grid grid-cols-1 gap-6">
              <Card>
                <CardHeader><CardTitle className="text-base">Average by Source {selectedDow !== 'all' ? `(DOW: ${DOW_LABELS[Number(selectedDow)]})` : ''}</CardTitle></CardHeader>
                <CardContent className="h-80 px-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <RBarChart data={bySource} margin={{ left: 12, right: 12, top: 8, bottom: 40 }}>
                      <CartesianGrid stroke={axisStroke} strokeDasharray="3 3" opacity={0.4} />
                      <XAxis dataKey="label" tick={axisTick} stroke={axisStroke} interval={0} angle={-20} textAnchor="end" height={60} />
                      <YAxis width={36} tick={axisTick} stroke={axisStroke} unit="m" />
                      <Tooltip formatter={(v, k)=>[`${round1(Number(v))} min`, k as string]} labelStyle={tooltipLabelStyle} contentStyle={tooltipContentStyle} />
                      <Legend />
                      <Bar dataKey="avgMin" name="Avg" fill={barFill1} radius={[6,6,0,0]} />
                      <Bar dataKey="bestMin" name="Best" fill={barFill2} radius={[6,6,0,0]} />
                    </RBarChart>
                  </ResponsiveContainer>
                </CardContent>
              </Card>
            </div>
          )}

          {view === 'both' && (
            <Card>
              <CardHeader><CardTitle className="text-base">Average Time by Source × Day</CardTitle></CardHeader>
              <CardContent>
                {bothMatrix.rows.length === 0 ? (
                  <div className="text-center text-muted-foreground py-8">No data for selection.</div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm border rounded">
                      <thead>
                        <tr>
                          <th className="text-left p-2 border-b">Source</th>
                          {DOW_ORDER.map(d => (
                            <th key={d} className="p-2 border-b text-center">{DOW_LABELS[d]}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {bothMatrix.rows.map(row => (
                          <tr key={row.source} className="border-t">
                            <td className="p-2 text-left whitespace-nowrap">{row.label}</td>
                            {row.cells.map(cell => {
                              const pct = bothMatrix.max ? (cell.avgMin / bothMatrix.max) : 0;
                              const bg = `color-mix(in oklab, var(--color-chart-2) ${Math.round(pct*60)}%, var(--color-card))`;
                              return (
                                <td key={cell.dow} className="p-2 text-center" style={{ background: bg }}>
                                  <div className="font-medium">{cell.count ? `${round1(cell.avgMin)}m` : '—'}</div>
                                  <div className="text-xs text-muted-foreground">{cell.count || 0}</div>
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {view === 'trend' && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Trend: Avg Solve Time over Solve Date {(selectedSource!=='all' || selectedDow!=='all') ? `(${selectedSource==='all' ? 'All Sources' : (PUZZLE_SOURCES.find(ps=>ps.value===selectedSource)?.label || selectedSource)} · ${selectedDow==='all' ? 'All Days' : DOW_LABELS[Number(selectedDow)]})` : '(All Sources · All Days)'}</CardTitle>
              </CardHeader>
              <CardContent className="h-72 px-0">
                {trendData.length === 0 ? (
                  <div className="text-center text-muted-foreground py-12">No trend data for current selection.</div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={trendData} margin={{ left: 8, right: 8, top: 8, bottom: 8 }}>
                      <CartesianGrid stroke={axisStroke} strokeDasharray="3 3" opacity={0.4} />
                      <XAxis dataKey="day" tick={axisTick} stroke={axisStroke} tickFormatter={(d: string) => d?.slice(5)} padding={{ left: 8, right: 8 }} />
                      <YAxis width={36} tick={axisTick} stroke={axisStroke} unit="m" />
                      <Tooltip formatter={(v, n)=>[`${round1(Number(v))} min`, (n as string)]} labelFormatter={(l)=> `Date: ${String(l).slice(5)}`} labelStyle={tooltipLabelStyle} contentStyle={tooltipContentStyle} />
                      <Legend />
                      <Line type="monotone" dataKey="avgMin" name="Per-solve time" stroke={lineStroke1} strokeWidth={2} dot={false} />
                      {trendData.length >= 5 && (
                        <Line type="monotone" dataKey="ma5" name="5-solve moving avg" stroke={'var(--color-chart-3)'} strokeDasharray="6 4" strokeWidth={2} dot={false} />
                      )}
                      {trendData.length >= 25 && (
                        <Line type="monotone" dataKey="ma25" name="25-solve moving avg" stroke={'var(--color-chart-5)'} strokeDasharray="2 6" strokeWidth={2} dot={false} />
                      )}
                    </LineChart>
                  </ResponsiveContainer>
                )}
              </CardContent>
            </Card>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
