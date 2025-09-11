import { useState, useEffect, useMemo } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PUZZLE_SOURCES } from "@/lib/constants";



async function fetchJSON(url: string) {
  const res = await fetch(url);
  return res.json();
}

interface StatsDialogProps {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  selfId: string;
}

interface BarChartProps {
  data: Array<{ label: string; value: number }>;
  unit: string;
  color?: string;
}

export function BarChart({ data, unit, color = "currentColor" }: BarChartProps) {
  const max = Math.max(1, ...data.map(d => d.value));
  const W = 480, H = 180, pad = 24;
  const barW = (W - pad * 2) / Math.max(1, data.length);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-48 border rounded bg-card">
      <line x1={pad} y1={H - pad} x2={W - pad} y2={H - pad} stroke="currentColor" opacity="0.2" />
      {data.map((d, i) => {
        const h = (d.value / max) * (H - pad * 2);
        const x = pad + i * barW + 4;
        const y = (H - pad) - h;
        return (
          <g key={i}>
            <rect x={x} y={y} width={barW - 8} height={h} rx="4" ry="4" fill={color} opacity="0.7" />
            <text x={x + (barW - 8) / 2} y={H - pad + 14} textAnchor="middle" fontSize="10">{d.label}</text>
            <text x={x + (barW - 8) / 2} y={y - 4} textAnchor="middle" fontSize="10">{d.value.toFixed(unit ? 1 : 0)}{unit && ` ${unit}`}</text>
          </g>
        );
      })}
    </svg>
  );
}

export function StatsDialog({ open, onOpenChange }: StatsDialogProps) {
  const [rows, setRows] = useState<Array<{ source: string; date: string; seconds: number; name: string }>>([]);
  const [selectedSource, setSelectedSource] = useState<string>('all');

  useEffect(() => {
    if (!open) return;
    (async () => {
      try {
        const j = await fetchJSON('/api/solves');
        setRows((j.solves || []).map((r: { source: string; date: string; seconds: number; name?: string }) => ({ source: r.source, date: r.date, seconds: r.seconds, name: r.name || '' })));
      } catch {
        setRows([]);
      }
    })();
  }, [open]);

  // Filter rows based on selected source
  const filteredRows = useMemo(() => {
    if (selectedSource === 'all') return rows;
    return rows.filter(r => r.source === selectedSource);
  }, [rows, selectedSource]);

  const byDow = useMemo(() => {
    const map: Record<number, { count: number; total: number; best: number }> = {};
    for (const r of filteredRows) {
      if (!r.date) continue;
      const [Y, M, D] = r.date.split('-').map(Number);
      const dow = new Date(Y, M - 1, D).getDay(); // 0=Sun
      map[dow] ??= { count: 0, total: 0, best: Infinity };
      map[dow].count++;
      map[dow].total += r.seconds || 0;
      map[dow].best = Math.min(map[dow].best, r.seconds || Infinity);
    }
    // Return Monday-Sunday order (1,2,3,4,5,6,0)
    return [1, 2, 3, 4, 5, 6, 0].map(dow => {
      const v = map[dow] || { count: 0, total: 0, best: Infinity };
      return {
        dow,
        count: v.count,
        avg: v.count ? v.total / v.count : 0,
        best: v.best === Infinity ? 0 : v.best
      };
    });
  }, [filteredRows]);

  // Get source options with pretty names
  const sourceOptions = useMemo(() => {
    const uniqueSources = [...new Set(rows.map(r => r.source))];
    return [
      { value: 'all', label: 'All Sources' },
      ...uniqueSources.map(source => {
        const prettyName = PUZZLE_SOURCES.find(ps => ps.value === source)?.label || source;
        return { value: source, label: prettyName };
      })
    ];
  }, [rows]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-5xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-2xl font-bold bg-gradient-to-r from-blue-600 to-purple-600 bg-clip-text text-transparent">
            📈 My Stats
          </DialogTitle>
        </DialogHeader>

        {/* Source Filter */}
        <div className="mb-6">
          <label className="text-sm font-medium mb-2 block">Filter by Source</label>
          <Select value={selectedSource} onValueChange={setSelectedSource}>
            <SelectTrigger className="w-64">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {sourceOptions.map(option => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 max-w-4xl mx-auto">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg flex items-center gap-2">
                📅 <span>Average Time by Day of Week</span>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <BarChart
                data={byDow.map(r => ({ label: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][r.dow === 0 ? 6 : r.dow - 1], value: r.avg / 60 }))}
                unit="min"
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-lg flex items-center gap-2">
                🏆 <span>Best Time by Day of Week</span>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <BarChart
                data={byDow.map(r => ({ label: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][r.dow === 0 ? 6 : r.dow - 1], value: r.best === 0 ? 0 : r.best / 60 }))}
                unit="min"
              />
            </CardContent>
          </Card>
        </div>

        <DialogFooter>
          <Button onClick={() => onOpenChange(false)} className="bg-gradient-to-r from-blue-600 to-purple-600 hover:from-blue-700 hover:to-purple-700">
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}