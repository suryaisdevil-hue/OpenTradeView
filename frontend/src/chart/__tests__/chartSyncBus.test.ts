import type { IChartApi, ISeriesApi, SeriesType, Time } from "lightweight-charts";
import { afterEach, describe, expect, it, vi } from "vitest";
import { chartSyncBus } from "../chartSyncBus";

function makeFakeChart() {
  return {
    setCrosshairPosition: vi.fn(),
    clearCrosshairPosition: vi.fn(),
    timeScale: () => ({ setVisibleRange: vi.fn() }),
  } as unknown as IChartApi;
}

describe("chartSyncBus cross-pane crosshair sync", () => {
  afterEach(() => {
    chartSyncBus.unregister("pane-a");
    chartSyncBus.unregister("pane-b");
  });

  it("uses target pane resolveTargetPrice to prevent cross-symbol price bleed", () => {
    const chartA = makeFakeChart();
    const chartB = makeFakeChart();
    const seriesB = {} as ISeriesApi<SeriesType, Time>;

    chartSyncBus.register("pane-a", chartA, {} as ISeriesApi<SeriesType, Time>, () => 450);
    chartSyncBus.register("pane-b", chartB, seriesB, (t) => (t === 1000 ? 120.5 : null));

    chartSyncBus.broadcastCrosshair("pane-a", 1000 as Time, 450);

    expect(chartA.setCrosshairPosition).not.toHaveBeenCalled();
    expect(chartB.setCrosshairPosition).toHaveBeenCalledTimes(1);
    expect(chartB.setCrosshairPosition).toHaveBeenCalledWith(120.5, 1000, seriesB);
    expect(chartB.clearCrosshairPosition).not.toHaveBeenCalled();
  });

  it("calls clearCrosshairPosition when target pane lacks timestamp instead of snapping", () => {
    const chartA = makeFakeChart();
    const chartB = makeFakeChart();
    const seriesB = {} as ISeriesApi<SeriesType, Time>;

    chartSyncBus.register("pane-a", chartA, {} as ISeriesApi<SeriesType, Time>);
    chartSyncBus.register("pane-b", chartB, seriesB, () => null);

    chartSyncBus.broadcastCrosshair("pane-a", 2000 as Time, 500);

    expect(chartB.setCrosshairPosition).not.toHaveBeenCalled();
    expect(chartB.clearCrosshairPosition).toHaveBeenCalledTimes(1);
  });

  it("clears crosshair on all sibling panes when time is undefined", () => {
    const chartA = makeFakeChart();
    const chartB = makeFakeChart();

    chartSyncBus.register("pane-a", chartA, {} as ISeriesApi<SeriesType, Time>);
    chartSyncBus.register("pane-b", chartB, {} as ISeriesApi<SeriesType, Time>);

    chartSyncBus.broadcastCrosshair("pane-a", undefined, undefined);

    expect(chartA.clearCrosshairPosition).not.toHaveBeenCalled();
    expect(chartB.clearCrosshairPosition).toHaveBeenCalledTimes(1);
  });

  it("prevents ping-pong broadcast loops via syncingCrosshair guard", () => {
    const chartA = makeFakeChart();
    const chartB = {
      setCrosshairPosition: vi.fn(() => {
        chartSyncBus.broadcastCrosshair("pane-b", 1000 as Time, 120);
      }),
      clearCrosshairPosition: vi.fn(),
      timeScale: () => ({ setVisibleRange: vi.fn() }),
    } as unknown as IChartApi;

    chartSyncBus.register("pane-a", chartA, {} as ISeriesApi<SeriesType, Time>, () => 450);
    chartSyncBus.register("pane-b", chartB, {} as ISeriesApi<SeriesType, Time>, () => 120);

    chartSyncBus.broadcastCrosshair("pane-a", 1000 as Time, 450);

    expect(chartB.setCrosshairPosition).toHaveBeenCalledTimes(1);
    expect(chartA.setCrosshairPosition).not.toHaveBeenCalled();
  });
});
