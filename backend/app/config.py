"""Application configuration module."""

from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict

DEFAULT_DB_PATH = str(Path(__file__).resolve().parents[2] / "data" / "openview.db")


class Settings(BaseSettings):
    """OpenView backend configuration, overridable via environment variables or .env."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    openview_port: int = 8088
    openview_access_password: str = ""
    openview_db_path: str = DEFAULT_DB_PATH
    openview_archive_interval_sec: int = 300
    openview_stream_interval_sec: int = 5
    openview_enable_yahoo_ws: bool = True
    openview_bar_sync_interval_sec: int = 45
    openview_alert_interval_sec: int = 5
    openview_enable_background_tasks: bool = True
    openview_enable_overnight_backfill: bool = True
    openview_enable_okx_ws: bool = True
    openview_okx_base_url: str = "https://www.okx.com"
    openview_okx_ws_url: str = "wss://ws.okx.com:8443/ws/v5/public"
    openview_quant_interval_sec: int = 10
    openview_quant_secret: str = ""
    openview_cors_origins: str = "*"
    feishu_webhook_url: str = ""
    feishu_webhook_secret: str = ""
    telegram_bot_token: str = ""
    telegram_chat_id: str = ""
    telegram_api_base: str = "https://api.telegram.org"
    genesis_alert_webhook_url: str = ""
    genesis_alert_webhook_secret: str = ""
    openview_headless_only: bool = False


settings = Settings()
