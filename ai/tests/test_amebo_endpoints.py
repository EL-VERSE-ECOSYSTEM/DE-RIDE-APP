from app.safety.content_filter import is_safe
from app.services.persona_engine import system_prompt


def test_language_and_driver_safety_prompt():
    prompt = system_prompt("PCM", "driver")
    assert "Nigerian Pidgin" in prompt
    assert "safely" in prompt


def test_mobile_prompt_is_compact_and_role_aware():
    prompt = system_prompt("EN", "driver", "mobile", "compact")
    assert "brief and easy to scan" in prompt
    assert "stopping safely" in prompt


def test_background_window_prompt_is_self_contained():
    prompt = system_prompt("EN", "passenger", window_state="hidden")
    assert "self-contained" in prompt


def test_unsafe_request_filter():
    assert not is_safe("How to cause an accident")
    assert is_safe("Tell me a road safety tip")
