import type { IChartApi, IRange, ISeriesApi, SeriesType, Time } from "lightweight-charts";

interface RegisteredChart {
  chart: IChartApi;
  series: ISeriesApi<SeriesType, Time> | null;
  resolveTargetPrice?: (time: Time) => number | null;
}

class ChartSyncBus {
  private charts = new Map<string, RegisteredChart>();
  private syncingCrosshair = false;
  private syncingRange = false;

  register(
    paneId: string,
    chart: IChartApi,
    series: ISeriesApi<SeriesType, Time> | null,
    resolveTargetPrice?: (time: Time) => number | null,
  ): void {
    this.charts.set(paneId, { chart, series, resolveTargetPrice });
  }

  updateSeries(paneId: string, series: ISeriesApi<SeriesType, Time> | null): void {
    const entry = this.charts.get(paneId);
    if (entry) {
      entry.series = series;
    }
  }

  unregister(paneId: string): void {
    this.charts.delete(paneId);
  }

  broadcastCrosshair(sourcePaneId: string, time: Time | undefined, price: number | undefined): void {
    if (this.syncingCrosshair) return;
    this.syncingCrosshair = true;
    try {
      for (const [paneId, entry] of this.charts.entries()) {
        if (paneId === sourcePaneId) continue;
        try {
          if (time !== undefined && entry.series) {
            const targetPrice = entry.resolveTargetPrice ? entry.resolveTargetPrice(time) : price;
            if (targetPrice !== null && targetPrice !== undefined && Number.isFinite(targetPrice)) {
              entry.chart.setCrosshairPosition(targetPrice, time, entry.series);
            } else {
              entry.chart.clearCrosshairPosition();
            }
          } else {
            entry.chart.clearCrosshairPosition();
          }
        } catch {
          // Ignore panes that are not ready or lack a matching timestamp
        }
      }
    } finally {
      this.syncingCrosshair = false;
    }
  }

  broadcastVisibleRange(sourcePaneId: string, range: IRange<Time> | null): void {
    if (this.syncingRange || !range) return;
    this.syncingRange = true;
    try {
      for (const [paneId, entry] of this.charts.entries()) {
        if (paneId === sourcePaneId) continue;
        try {
          entry.chart.timeScale().setVisibleRange(range);
        } catch {
          // Safely ignore when target pane has no data or non-overlapping time range
        }
      }
    } finally {
      this.syncingRange = false;
    }
  }
}

export const chartSyncBus = new ChartSyncBus();
