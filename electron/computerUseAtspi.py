#!/usr/bin/env python3
"""AT-SPI accessibility bridge for Struct's computer use.

Reads one JSON request on stdin and writes one JSON reply on stdout:

  {"op": "tree", "maxDepth": 6, "maxElements": 120}
    -> {"ok": true, "apps": [{"app": "Firefox", "elements": [
          {"role": "push button", "name": "Send", "bounds": {...}, "actions": ["click"]}]}]}

  {"op": "click", "role": "push button", "name": "Send"}
    -> {"ok": true, "role": ..., "name": ..., "action": "click", "bounds": {...}}

AT-SPI exposes the semantic tree every app publishes for screen readers, which
is far more reliable than matching pixels when an agent has to find a control.
"""

import json
import sys

try:
    import gi

    gi.require_version("Atspi", "2.0")
    from gi.repository import Atspi
except Exception as exc:  # pragma: no cover - depends on the host packages
    print(json.dumps({"ok": False, "error": f"AT-SPI is unavailable: {exc}"}))
    sys.exit(0)


def bounds_of(element):
    try:
        component = element.get_component_iface()
        if not component:
            return None
        rect = component.get_extents(Atspi.CoordType.SCREEN)
        if rect.width <= 0 or rect.height <= 0:
            return None
        return {
            "x": int(rect.x),
            "y": int(rect.y),
            "width": int(rect.width),
            "height": int(rect.height),
        }
    except Exception:
        return None


def actions_of(element):
    try:
        action = element.get_action_iface()
        if not action:
            return []
        return [
            action.get_action_name(index) or ""
            for index in range(action.get_n_actions())
        ]
    except Exception:
        return []


def info_of(element, depth):
    try:
        role = element.get_role_name() or ""
        name = element.get_name() or ""
        children = []
        if depth > 0:
            for index in range(element.get_child_count()):
                child = element.get_child_at_index(index)
                if child is not None:
                    child_info = info_of(child, depth - 1)
                    if child_info:
                        children.append(child_info)
        return {
            "role": role,
            "name": name,
            "bounds": bounds_of(element),
            "actions": actions_of(element),
            "children": children,
        }
    except Exception:
        return None


def flatten(info, out, limit):
    if not info or len(out) >= limit:
        return
    if info.get("bounds") or info.get("name") or info.get("actions"):
        out.append(
            {
                "role": info.get("role"),
                "name": info.get("name"),
                "bounds": info.get("bounds"),
                "actions": info.get("actions"),
            }
        )
    for child in info.get("children", []):
        flatten(child, out, limit)


def desktop_apps():
    desktop = Atspi.get_desktop(0)
    for index in range(desktop.get_child_count()):
        app = desktop.get_child_at_index(index)
        if app is not None:
            yield app


def do_tree(payload):
    max_depth = max(1, min(12, int(payload.get("maxDepth", 6))))
    limit = max(10, min(400, int(payload.get("maxElements", 120))))
    apps = []
    for app in desktop_apps():
        try:
            name = app.get_name() or ""
        except Exception:
            continue
        if not name or name == "at-spi2-registryd":
            continue
        flat = []
        flatten(info_of(app, max_depth), flat, limit)
        if flat:
            apps.append({"app": name, "elements": flat})
    return {"ok": True, "apps": apps}


def do_click(payload):
    role = (payload.get("role") or "").lower()
    name = (payload.get("name") or "").lower()
    if not name and not role:
        return {"ok": False, "error": "Give a role and/or a name to match."}

    target = None

    def search(element):
        nonlocal target
        if target is not None:
            return
        try:
            element_role = (element.get_role_name() or "").lower()
            element_name = (element.get_name() or "").lower()
            if (not role or element_role == role) and (not name or name in element_name):
                target = element
                return
            for index in range(element.get_child_count()):
                child = element.get_child_at_index(index)
                if child is not None:
                    search(child)
        except Exception:
            return

    for app in desktop_apps():
        search(app)
        if target is not None:
            break

    if target is None:
        return {"ok": False, "error": "No matching element in the accessibility tree."}

    performed = None
    try:
        action = target.get_action_iface()
        if action and action.get_n_actions() > 0:
            action.do_action(0)
            performed = action.get_action_name(0)
    except Exception:
        performed = None
    try:
        component = target.get_component_iface()
        if component:
            component.grab_focus()
    except Exception:
        pass
    return {
        "ok": True,
        "role": target.get_role_name(),
        "name": target.get_name(),
        "action": performed,
        "bounds": bounds_of(target),
    }


def locate(payload):
    """Find an element and return its identity/bounds without clicking."""
    role = (payload.get("role") or "").lower()
    name = (payload.get("name") or "").lower()
    target = None

    def search(element):
        nonlocal target
        if target is not None:
            return
        try:
            element_role = (element.get_role_name() or "").lower()
            element_name = (element.get_name() or "").lower()
            if (not role or element_role == role) and (not name or name in element_name):
                target = element
                return
            for index in range(element.get_child_count()):
                child = element.get_child_at_index(index)
                if child is not None:
                    search(child)
        except Exception:
            return

    for app in desktop_apps():
        search(app)
        if target is not None:
            break
    if target is None:
        return {"ok": False, "error": "No matching element in the accessibility tree."}
    return {
        "ok": True,
        "role": target.get_role_name(),
        "name": target.get_name(),
        "bounds": bounds_of(target),
        "actions": actions_of(target),
    }


PROTECTED_WINDOWS = {'struct', 'struct mobile'}


def do_close_window(payload):
    name = (payload.get('name') or '').strip().lower()
    if not name:
        return {'ok': False, 'error': 'Give the window/app name to close.'}
    if name in PROTECTED_WINDOWS:
        return {'ok': False, 'error': 'Refusing to close Struct itself.'}
    target = None

    def search(element):
        nonlocal target
        if target is not None:
            return
        try:
            role = (element.get_role_name() or '').lower()
            element_name = (element.get_name() or '').lower()
            if element_name in PROTECTED_WINDOWS and name in element_name:
                target = ('protected', element)
                return
            if role == 'frame' and name in element_name:
                action = element.get_action_iface()
                if action:
                    for index in range(action.get_n_actions()):
                        if 'close' in (action.get_action_name(index) or '').lower():
                            target = (index, element)
                            return
            for index in range(element.get_child_count()):
                child = element.get_child_at_index(index)
                if child is not None:
                    search(child)
        except Exception:
            return

    for app in desktop_apps():
        search(app)
        if target is not None:
            break
    if target is None:
        return {'ok': False, 'error': 'No closable window matched.'}
    action_index, element = target
    if action_index == 'protected':
        return {'ok': False, 'error': 'Refusing to close Struct itself.'}
    try:
        element.get_action_iface().do_action(action_index)
    except Exception as exc:
        return {'ok': False, 'error': str(exc)}
    return {'ok': True, 'name': element.get_name()}


def main():
    try:
        payload = json.load(sys.stdin)
    except Exception:
        payload = {}
    op = payload.get("op", "tree")
    if op == "tree":
        print(json.dumps(do_tree(payload)))
    elif op == "close_window":
        print(json.dumps(do_close_window(payload)))
    elif op == "locate":
        print(json.dumps(locate(payload)))
    elif op == "click":
        print(json.dumps(do_click(payload)))
    else:
        print(json.dumps({"ok": False, "error": f"Unknown op: {op}"}))


if __name__ == "__main__":
    main()
