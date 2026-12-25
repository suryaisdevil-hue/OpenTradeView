"""Market overview and heatmap routes (screener, calendar, aggregated news, treemap heatmap, and presets)."""

from typing import Literal

from fastapi import APIRouter, HTTPException, Query, Request

from app.models import (
    AggregatedNewsResponse,
    CalendarResponse,
    GexLevelsResponse,
    HeatmapPresetCreateRequest,
    HeatmapPresetModel,
    HeatmapPresetUpdateRequest,
    HeatmapResponse,
    HeatmapSparklinesResponse,
    MacroShieldResponse,
    MarketOverviewResponse,
    MarketPositioningResponse,
    ScreenerResponse,
    SignalScannerResponse,
)

router = APIRouter(tags=["market_hub"])


@router.get("/api/market/screener", response_model=ScreenerResponse)
async def get_market_screener(
    request: Request,
    pool: str = Query(default="sp_core", pattern="^(sp_core|watchlist|all)$"),
    sort: str = Query(
        default="change_percent",
        pattern="^(symbol|price|change_percent|amplitude_pct|volume|dollar_volume|market_cap|pe_ratio|rsi14)$",
    ),
    order: str = Query(default="desc", pattern="^(asc|desc)$"),
    q: str = Query(default=""),
    sector: str = Query(default="all"),
    rsi_filter: str = Query(default="all", pattern="^(all|overbought|oversold)$"),
):
    hub = request.app.state.market_hub
    return await hub.get_screener(pool=pool, sort=sort, order=order, q=q, sector=sector, rsi_filter=rsi_filter)


@router.get("/api/market/calendar", response_model=CalendarResponse)
async def get_market_calendar(
    request: Request,
    scope: str = Query(default="watchlist", pattern="^(watchlist|core)$"),
):
    hub = request.app.state.market_hub
    return await hub.get_calendar(scope=scope)


@router.get("/api/market/news", response_model=AggregatedNewsResponse)
async def get_market_news(
    request: Request,
    scope: str = Query(default="watchlist", pattern="^(watchlist|symbol)$"),
    symbol: str = Query(default="AAPL"),
):
    hub = request.app.state.market_hub
    return await hub.get_news(scope=scope, symbol=symbol)


@router.get("/api/market/heatmap", response_model=HeatmapResponse)
async def get_market_heatmap(
    request: Request,
    preset: str = Query(default="sp_core"),
    group_id: str = Query(default="all"),
    session_mode: Literal["eth", "rth"] = Query(default="eth"),
):
    hub = request.app.state.market_hub
    return await hub.get_heatmap(preset=preset, group_id=group_id, session_mode=session_mode)


@router.get("/api/market/heatmap/sparklines", response_model=HeatmapSparklinesResponse)
async def get_market_heatmap_sparklines(
    request: Request,
    symbols: str = Query(..., min_length=1),
    period: str = Query(default="1d", pattern="^(1d|1w|1m|3m|6m|ytd|1y)$"),
):
    hub = request.app.state.market_hub
    sym_list = [s.strip() for s in symbols.split(",") if s.strip()]
    return await hub.get_heatmap_sparklines(sym_list, period=period)


@router.get("/api/market/overview", response_model=MarketOverviewResponse)
async def get_market_overview(
    request: Request,
    refresh: bool = Query(default=False),
    session_mode: Literal["eth", "rth"] = Query(default="eth"),
):
    hub = request.app.state.market_hub
    return await hub.get_market_overview(refresh=refresh, session_mode=session_mode)


@router.get("/api/market/gex/{symbol}", response_model=GexLevelsResponse)
async def get_market_gex(
    request: Request,
    symbol: str,
    refresh: bool = Query(default=False),
):
    hub = request.app.state.market_hub
    return await hub.get_gex_levels(symbol=symbol, refresh=refresh)


@router.get("/api/market/positioning", response_model=MarketPositioningResponse)
async def get_market_positioning(
    request: Request,
    refresh: bool = Query(default=False),
):
    hub = request.app.state.market_hub
    return await hub.get_market_positioning(refresh=refresh)


@router.get("/api/market/macro-shield", response_model=MacroShieldResponse)
async def get_market_macro_shield(
    request: Request,
    refresh: bool = Query(default=False),
):
    hub = request.app.state.market_hub
    return await hub.get_macro_shield(refresh=refresh)


@router.get("/api/market/scanner/signals", response_model=SignalScannerResponse)
async def get_market_signal_scanner(
    request: Request,
    pool: str = Query(default="sp_core", pattern="^(sp_core|watchlist|all)$"),
    grade: str = Query(default="all", pattern="^(all|A|B|C)$"),
    side: str = Query(default="all", pattern="^(all|left|right)$"),
    q: str = Query(default=""),
    refresh: bool = Query(default=False),
):
    hub = request.app.state.market_hub
    return await hub.get_signal_scanner(pool=pool, grade=grade, side=side, q=q, refresh=refresh)


@router.get("/api/heatmaps", response_model=list[HeatmapPresetModel])
def list_heatmap_presets(request: Request):
    hub = request.app.state.market_hub
    return hub.list_heatmap_presets()


@router.post("/api/heatmaps", response_model=HeatmapPresetModel)
def create_heatmap_preset(request: Request, payload: HeatmapPresetCreateRequest):
    hub = request.app.state.market_hub
    if not payload.name.strip():
        raise HTTPException(status_code=400, detail="Heatmap preset name cannot be empty")
    return hub.create_heatmap_preset(payload.name, payload.symbols)


@router.put("/api/heatmaps/{preset_id}", response_model=HeatmapPresetModel)
def update_heatmap_preset(request: Request, preset_id: str, payload: HeatmapPresetUpdateRequest):
    hub = request.app.state.market_hub
    updated = hub.update_heatmap_preset(preset_id, name=payload.name, symbols=payload.symbols)
    if not updated:
        raise HTTPException(status_code=404, detail="Custom heatmap preset not found")
    return updated


@router.delete("/api/heatmaps/{preset_id}")
def delete_heatmap_preset(request: Request, preset_id: str):
    hub = request.app.state.market_hub
    if not hub.delete_heatmap_preset(preset_id):
        raise HTTPException(status_code=404, detail="Custom heatmap preset not found")
    return {"deleted": preset_id}
