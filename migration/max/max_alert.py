"""Send fixed ArchiMath notifications to one configured MAX account."""
import json
import re
import ssl
import urllib.request
from urllib.error import HTTPError, URLError

URL = "https://platform-api2.max.ru/messages"
TEXT = {
    "lead": "Новая заявка на сайте Архи. https://archimath.ru/admin.php",
    "backup": "Заявка сохранена в резерве. Проверьте работу сайта Архи.",
    "test": "Архи · Проверка уведомлений MAX. Тестовая заявка не создавалась.",
}


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def send(kind, *, token, recipient, ca_file=None, transport=None):
    """No lead fields or arbitrary message can be supplied. Never log the token."""
    if kind not in TEXT or not re.fullmatch(r"[1-9][0-9]{0,18}", str(recipient)):
        raise ValueError("Invalid notification kind or account")
    if not isinstance(token, str) or not re.fullmatch(r"[!-~]{1,2048}", token):
        raise ValueError("Invalid bot configuration")
    request = urllib.request.Request(
        URL + "?user_id=" + str(recipient) + "&disable_link_preview=true",
        data=json.dumps({"text": TEXT[kind]}, ensure_ascii=False).encode(),
        headers={"Authorization": token, "Content-Type": "application/json"},
        method="POST",
    )
    if transport is None:
        context = ssl.create_default_context(cafile=ca_file)
        transport = urllib.request.build_opener(
            urllib.request.ProxyHandler({}), NoRedirect(),
            urllib.request.HTTPSHandler(context=context)
        ).open
    try:
        with transport(request, timeout=8) as response:
            if response.status != 200:
                return False
            msg = json.loads(response.read(65536))
            if isinstance(msg, dict):
                msg = msg.get("message", msg)
            return isinstance(msg, dict) and isinstance(msg.get("body"), dict) and bool(msg["body"].get("mid"))
    except (HTTPError, URLError, OSError, ValueError):
        return False
