"""
运行时路径解析
==============

源码运行时，可写数据（uploads、logs）默认放在 backend/ 目录下，与原项目保持一致。

桌面应用（Electron）打包后程序目录通常是只读的，因此通过环境变量
``MIROFISH_DATA_DIR`` 把可写数据重定向到用户数据目录（例如
``%APPDATA%/MiroFish``）。所有需要读写上传文件、模拟数据、报告、日志的模块
都应通过本模块获取路径，而不要再用 ``__file__`` 拼接 ``../../uploads``。
"""

import os

# backend/ 源码根目录（app/paths.py 的上两级）
BACKEND_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))


def _resolve_data_root() -> str:
    configured = os.environ.get('MIROFISH_DATA_DIR', '').strip()
    if configured:
        return os.path.abspath(os.path.expanduser(configured))
    return BACKEND_ROOT


# 可写数据根目录
DATA_ROOT = _resolve_data_root()
UPLOADS_DIR = os.path.join(DATA_ROOT, 'uploads')
SIMULATIONS_DIR = os.path.join(UPLOADS_DIR, 'simulations')
REPORTS_DIR = os.path.join(UPLOADS_DIR, 'reports')
LOGS_DIR = os.path.join(DATA_ROOT, 'logs')

# 随源码分发的只读资源
SCRIPTS_DIR = os.path.join(BACKEND_ROOT, 'scripts')


def simulation_dir(simulation_id: str) -> str:
    """某个模拟的数据目录：<UPLOADS>/simulations/<simulation_id>"""
    return os.path.join(SIMULATIONS_DIR, simulation_id)


def ensure_dir(path: str) -> str:
    os.makedirs(path, exist_ok=True)
    return path
