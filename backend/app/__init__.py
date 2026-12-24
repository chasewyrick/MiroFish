"""
MiroFish Backend - Flask应用工厂
"""

import os
import warnings

# 抑制 multiprocessing resource_tracker 的警告（来自第三方库如 transformers）
# 需要在所有其他导入之前设置
warnings.filterwarnings("ignore", message=".*resource_tracker.*")

from flask import Flask, jsonify, request, send_from_directory
from flask_cors import CORS

from .config import Config
from .utils.logger import setup_logger, get_logger


def create_app(config_class=Config):
    """Flask应用工厂函数"""
    app = Flask(__name__)
    app.config.from_object(config_class)
    
    # 设置JSON编码：确保中文直接显示（而不是 \uXXXX 格式）
    # Flask >= 2.3 使用 app.json.ensure_ascii，旧版本使用 JSON_AS_ASCII 配置
    if hasattr(app, 'json') and hasattr(app.json, 'ensure_ascii'):
        app.json.ensure_ascii = False
    
    # 设置日志
    logger = setup_logger('mirofish')
    
    # 只在 reloader 子进程中打印启动信息（避免 debug 模式下打印两次）
    is_reloader_process = os.environ.get('WERKZEUG_RUN_MAIN') == 'true'
    debug_mode = app.config.get('DEBUG', False)
    should_log_startup = not debug_mode or is_reloader_process
    
    if should_log_startup:
        logger.info("=" * 50)
        logger.info("MiroFish Backend 启动中...")
        logger.info("=" * 50)
    
    # 启用CORS（/health 也需要：iOS 应用连接服务器前会跨域探测健康检查）
    CORS(app, resources={r"/api/*": {"origins": "*"}, r"/health": {"origins": "*"}})
    
    # 注册模拟进程清理函数（确保服务器关闭时终止所有模拟进程）
    from .services.simulation_runner import SimulationRunner
    SimulationRunner.register_cleanup()
    if should_log_startup:
        logger.info("已注册模拟进程清理函数")
    
    # 请求日志中间件
    @app.before_request
    def log_request():
        logger = get_logger('mirofish.request')
        logger.debug(f"请求: {request.method} {request.path}")
        if request.content_type and 'json' in request.content_type:
            logger.debug(f"请求体: {request.get_json(silent=True)}")
    
    @app.after_request
    def log_response(response):
        logger = get_logger('mirofish.request')
        logger.debug(f"响应: {response.status_code}")
        return response
    
    # 注册蓝图
    from .api import graph_bp, simulation_bp, report_bp, live_bp
    app.register_blueprint(graph_bp, url_prefix='/api/graph')
    app.register_blueprint(simulation_bp, url_prefix='/api/simulation')
    app.register_blueprint(report_bp, url_prefix='/api/report')
    app.register_blueprint(live_bp, url_prefix='/api/live')
    
    # 健康检查
    @app.route('/health')
    def health():
        return {'status': 'ok', 'service': 'MiroFish Backend'}

    # 桌面应用：由 Flask 直接托管构建好的前端（frontend/dist），实现前后端同源
    # 通过环境变量 MIROFISH_FRONTEND_DIR 开启；不影响原有的前后端分离开发模式
    frontend_dist = app.config.get('FRONTEND_DIST_DIR')
    if frontend_dist:
        frontend_dist = os.path.abspath(frontend_dist)
        if os.path.isfile(os.path.join(frontend_dist, 'index.html')):
            if should_log_startup:
                logger.info(f"托管前端静态资源: {frontend_dist}")

            @app.route('/', defaults={'path': ''})
            @app.route('/<path:path>')
            def serve_frontend(path):
                # API / 健康检查路径不落入 SPA 回退
                if path == 'api' or path.startswith('api/') or path == 'health':
                    return jsonify({'success': False, 'error': 'Not found'}), 404
                full_path = os.path.join(frontend_dist, path)
                if path and os.path.isfile(full_path):
                    return send_from_directory(frontend_dist, path)
                # Vue Router history 模式：其余路径都返回 index.html
                return send_from_directory(frontend_dist, 'index.html')
        else:
            logger.warning(f"MIROFISH_FRONTEND_DIR 无效（缺少 index.html）: {frontend_dist}")
    
    if should_log_startup:
        logger.info("MiroFish Backend 启动完成")
    
    return app

