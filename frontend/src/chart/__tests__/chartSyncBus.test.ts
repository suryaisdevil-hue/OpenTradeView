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

describe("chartSyncBus 跨分屏十字线同步", () => {
  afterEach(() => {
    chartSyncBus.unregister("pane-a");
    chartSyncBus.unregister("pane-b");
  });

  it("广播时优先使用目标分屏 resolveTargetPrice，避免跨标的价位污染", () => {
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

  it("目标分屏无该时间戳数据时调用 clearCrosshairPosition 而非强行吸附", () => {
    const chartA = makeFakeChart();
    const chartB = makeFakeChart();
    const seriesB = {} as ISeriesApi<SeriesType, Time>;

    chartSyncBus.register("pane-a", chartA, {} as ISeriesApi<SeriesType, Time>);
    chartSyncBus.register("pane-b", chartB, seriesB, () => null);

    chartSyncBus.broadcastCrosshair("pane-a", 2000 as Time, 500);

    expect(chartB.setCrosshairPosition).not.toHaveBeenCalled();
    expect(chartB.clearCrosshairPosition).toHaveBeenCalledTimes(1);
  });

  it("time 为 undefined 时清空所有兄弟分屏十字线", () => {
    const chartA = makeFakeChart();
    const chartB = makeFakeChart();

    chartSyncBus.register("pane-a", chartA, {} as ISeriesApi<SeriesType, Time>);
    chartSyncBus.register("pane-b", chartB, {} as ISeriesApi<SeriesType, Time>);

    chartSyncBus.broadcastCrosshair("pane-a", undefined, undefined);

    expect(chartA.clearCrosshairPosition).not.toHaveBeenCalled();
    expect(chartB.clearCrosshairPosition).toHaveBeenCalledTimes(1);
  });

  it("防重入锁 syncingCrosshair 防止回环乒乓广播", () => {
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
