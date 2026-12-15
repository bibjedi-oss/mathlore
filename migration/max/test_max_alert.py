import json
from io import BytesIO
from max_alert import send, TEXT

class Mock(BytesIO):
    status = 200

def test_transport(request, timeout):
    assert timeout == 8
    assert request.full_url == 'https://platform-api2.max.ru/messages?user_id=123&disable_link_preview=true'
    assert request.get_header("Authorization") == "test-only"
    assert request.method == 'POST'
    assert json.loads(request.data) == {"text": TEXT[kind]}
    return Mock(b'{"message":{"body":{"mid":"sample"}}}')

config = dict(token="test-only", recipient=123)
for kind in ("lead", "backup", "test"):
    assert send(kind, transport=test_transport, **config)
for response in [b"{}", b"invalid", b'{"body":null}', b'{"code":"error"}']:
    assert not send("lead", transport=lambda *a, **k: Mock(response), **config)
for kind, recipient in [("free text",123), ("lead","123&chat_id=2")]:
    try:
        send(kind, token="test-only", recipient=recipient, transport=test_transport)
    except ValueError:
        continue
    raise AssertionError("Invalid input accepted")
print("9 offline checks passed")
