#!/usr/bin/env python3
"""Struct X11 input + capture helper (ctypes + XTEST, stdlib only).

Targets one X display (from $DISPLAY or --display) and speaks the same
newline-delimited JSON protocol as computerUseInput.py:

  {"op":"move","x":123,"y":45}
  {"op":"click","button":"left","count":1}
  {"op":"scroll","dy":3,"dx":0}
  {"op":"type":"hello"}
  {"op":"key","key":"ctrl+s"}
  {"op":"focus"}
  {"op":"info"}
  {"op":"screenshot"}            -> {"ok":true,"png":"<base64>","width":..,"height":..}
  {"op":"quit"}

Unlike the uinput helper (which moves the real system pointer), this one
injects into a specific X server via XTEST, so each virtual desktop has its
own independent pointer and keyboard. Screenshots use XGetImage and a tiny
stdlib PNG encoder, so no ffmpeg/scrot/xwd is required.
"""

import base64
import ctypes
import ctypes.util
import json
import os
import struct
import sys
import time
import zlib

x11 = ctypes.CDLL(ctypes.util.find_library("X11") or "libX11.so.6")

Display = ctypes.c_void_p
Window = ctypes.c_ulong
GC = ctypes.c_void_p

x11.XOpenDisplay.argtypes = [ctypes.c_char_p]
x11.XOpenDisplay.restype = Display
x11.XCloseDisplay.argtypes = [Display]
x11.XDefaultScreen.argtypes = [Display]
x11.XDefaultScreen.restype = ctypes.c_int
x11.XDefaultRootWindow.argtypes = [Display]
x11.XDefaultRootWindow.restype = Window
x11.XDisplayWidth.argtypes = [Display, ctypes.c_int]
x11.XDisplayWidth.restype = ctypes.c_int
x11.XDisplayHeight.argtypes = [Display, ctypes.c_int]
x11.XDisplayHeight.restype = ctypes.c_int
x11.XSetWindowBackground.argtypes = [Display, Window, ctypes.c_ulong]
x11.XClearWindow.argtypes = [Display, Window]
x11.XDefaultGC.argtypes = [Display, ctypes.c_int]
x11.XDefaultGC.restype = GC
x11.XSetForeground.argtypes = [Display, GC, ctypes.c_ulong]
x11.XFillRectangle.argtypes = [Display, Window, GC, ctypes.c_int, ctypes.c_int, ctypes.c_uint, ctypes.c_uint]
x11.XFillRectangle.restype = ctypes.c_int
x11.XStringToKeysym.argtypes = [ctypes.c_char_p]
x11.XStringToKeysym.restype = ctypes.c_ulong
x11.XKeysymToKeycode.argtypes = [Display, ctypes.c_ulong]
x11.XKeysymToKeycode.restype = ctypes.c_ubyte
x11.XFlush.argtypes = [Display]
x11.XSync.argtypes = [Display, ctypes.c_int]

x11.XQueryPointer.argtypes = [
    Display,
    Window,
    ctypes.POINTER(Window),
    ctypes.POINTER(Window),
    ctypes.POINTER(ctypes.c_int),
    ctypes.POINTER(ctypes.c_int),
    ctypes.POINTER(ctypes.c_int),
    ctypes.POINTER(ctypes.c_int),
    ctypes.POINTER(ctypes.c_uint),
]
x11.XQueryPointer.restype = ctypes.c_int
x11.XSetInputFocus.argtypes = [Display, Window, ctypes.c_int, ctypes.c_ulong]
x11.XSetInputFocus.restype = ctypes.c_int
x11.XGetInputFocus.argtypes = [Display, ctypes.POINTER(Window), ctypes.POINTER(ctypes.c_int)]
x11.XGetInputFocus.restype = ctypes.c_int

x11.XQueryTree.argtypes = [
    Display,
    Window,
    ctypes.POINTER(Window),
    ctypes.POINTER(Window),
    ctypes.POINTER(ctypes.POINTER(Window)),
    ctypes.POINTER(ctypes.c_uint),
]
x11.XQueryTree.restype = ctypes.c_int
x11.XFree.argtypes = [ctypes.c_void_p]
x11.XFree.restype = ctypes.c_int

x11.XGetImage.argtypes = [
    Display,
    Window,
    ctypes.c_int,
    ctypes.c_int,
    ctypes.c_uint,
    ctypes.c_uint,
    ctypes.c_ulong,
    ctypes.c_int,
]
x11.XGetImage.restype = ctypes.c_void_p
x11.XDestroyImage.argtypes = [ctypes.c_void_p]
x11.XDestroyImage.restype = ctypes.c_int


class XImage(ctypes.Structure):
    """LP64 XImage layout (x86_64 / aarch64 Linux)."""

    _fields_ = [
        ("width", ctypes.c_int),
        ("height", ctypes.c_int),
        ("xoffset", ctypes.c_int),
        ("format", ctypes.c_int),
        ("data", ctypes.c_void_p),
        ("byte_order", ctypes.c_int),
        ("bitmap_unit", ctypes.c_int),
        ("bitmap_bit_order", ctypes.c_int),
        ("bitmap_pad", ctypes.c_int),
        ("depth", ctypes.c_int),
        ("bytes_per_line", ctypes.c_int),
        ("bits_per_pixel", ctypes.c_int),
        ("red_mask", ctypes.c_ulong),
        ("green_mask", ctypes.c_ulong),
        ("blue_mask", ctypes.c_ulong),
    ]


xtst = ctypes.CDLL(ctypes.util.find_library("Xtst") or "libXtst.so.6")
xtst.XTestFakeMotionEvent.argtypes = [Display, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_ulong]
xtst.XTestFakeMotionEvent.restype = ctypes.c_int
xtst.XTestFakeButtonEvent.argtypes = [Display, ctypes.c_uint, ctypes.c_int, ctypes.c_ulong]
xtst.XTestFakeButtonEvent.restype = ctypes.c_int
xtst.XTestFakeKeyEvent.argtypes = [Display, ctypes.c_uint, ctypes.c_int, ctypes.c_ulong]
xtst.XTestFakeKeyEvent.restype = ctypes.c_int

BUTTONS = {"left": 1, "middle": 2, "right": 3}
ALL_PLANES = ctypes.c_ulong(-1).value
ZPIXMAP = 2

MODIFIERS = {
    "ctrl": "Control_L",
    "control": "Control_L",
    "alt": "Alt_L",
    "shift": "Shift_L",
    "super": "Super_L",
    "meta": "Super_L",
}

NAMED_KEYS = {
    "enter": "Return",
    "return": "Return",
    "tab": "Tab",
    "esc": "Escape",
    "escape": "Escape",
    "space": "space",
    "backspace": "BackSpace",
    "delete": "Delete",
    "insert": "Insert",
    "home": "Home",
    "end": "End",
    "pageup": "Page_Up",
    "pagedown": "Page_Down",
    "up": "Up",
    "down": "Down",
    "left": "Left",
    "right": "Right",
    "menu": "Menu",
    "capslock": "Caps_Lock",
}

SHIFT_CHARS = {
    "!": "1",
    "@": "2",
    "#": "3",
    "$": "4",
    "%": "5",
    "^": "6",
    "&": "7",
    "*": "8",
    "(": "9",
    ")": "0",
    "_": "minus",
    "+": "equal",
    "{": "bracketleft",
    "}": "bracketright",
    "|": "backslash",
    ":": "semicolon",
    '"': "apostrophe",
    "<": "comma",
    ">": "period",
    "?": "slash",
    "~": "grave",
}

PLAIN_CHARS = {
    "-": "minus",
    "=": "equal",
    "[": "bracketleft",
    "]": "bracketright",
    "\\": "backslash",
    ";": "semicolon",
    "'": "apostrophe",
    ",": "comma",
    ".": "period",
    "/": "slash",
    "`": "grave",
    " ": "space",
}


def _png(width, height, rgb):
    """Encode packed 8-bit RGB rows as a PNG (filter 0, zlib)."""
    raw = bytearray()
    stride = width * 3
    for y in range(height):
        raw.append(0)
        raw += rgb[y * stride : (y + 1) * stride]

    def chunk(tag, payload):
        return (
            struct.pack(">I", len(payload))
            + tag
            + payload
            + struct.pack(">I", zlib.crc32(tag + payload) & 0xFFFFFFFF)
        )

    header = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", header)
        + chunk(b"IDAT", zlib.compress(bytes(raw), 6))
        + chunk(b"IEND", b"")
    )


class X11:
    def __init__(self, name):
        self.display = x11.XOpenDisplay(name.encode() if name else None)
        if not self.display:
            raise RuntimeError("cannot open X display %r" % (name or os.environ.get("DISPLAY")))
        self.screen = x11.XDefaultScreen(self.display)
        self.root = x11.XDefaultRootWindow(self.display)
        self.width = x11.XDisplayWidth(self.display, self.screen)
        self.height = x11.XDisplayHeight(self.display, self.screen)
        self.paint_root()

    def paint_root(self):
        """Give the bare Xvfb root a visible dark desktop with a faint grid.

        Without this the whole screen is pure black, which looks like a broken
        capture and gives the agent no sense of scale or orientation.
        """
        try:
            x11.XSetWindowBackground(self.display, self.root, 0x20242A)
            x11.XClearWindow(self.display, self.root)
            gc = x11.XDefaultGC(self.display, self.screen)
            x11.XSetForeground(self.display, gc, 0x2A3038)
            for gx in range(0, self.width, 64):
                x11.XFillRectangle(self.display, self.root, gc, gx, 0, 1, self.height)
            for gy in range(0, self.height, 64):
                x11.XFillRectangle(self.display, self.root, gc, 0, gy, self.width, 1)
            self.sync()
        except Exception:
            # A themed root is cosmetic; never block input over it.
            pass

    def sync(self):
        x11.XSync(self.display, 0)

    def keysym(self, name):
        return x11.XStringToKeysym(name.encode())

    def keycode(self, name):
        ks = self.keysym(name)
        if not ks:
            return 0
        return int(x11.XKeysymToKeycode(self.display, ks))

    def key(self, name, down):
        code = self.keycode(name)
        if not code:
            raise ValueError("unknown key: %s" % name)
        xtst.XTestFakeKeyEvent(self.display, code, 1 if down else 0, 0)

    def tap(self, name, shift=False):
        if shift:
            self.key("Shift_L", True)
        self.key(name, True)
        self.sync()
        time.sleep(0.006)
        self.key(name, False)
        if shift:
            self.key("Shift_L", False)
        self.sync()
        time.sleep(0.004)
        time.sleep(0.004)

    def move(self, x, y):
        x = max(0, min(self.width - 1, int(round(x))))
        y = max(0, min(self.height - 1, int(round(y))))
        xtst.XTestFakeMotionEvent(self.display, self.screen, x, y, 0)
        self.sync()
        return x, y

    def click(self, button, count):
        btn = BUTTONS.get(str(button), None)
        if btn is None:
            raise ValueError("unknown button: %s" % button)
        count = max(1, min(3, int(count)))
        for _ in range(count):
            xtst.XTestFakeButtonEvent(self.display, btn, 1, 0)
            self.sync()
            time.sleep(0.02)
            xtst.XTestFakeButtonEvent(self.display, btn, 0, 0)
            self.sync()
            time.sleep(0.04)
        return count

    def scroll(self, dy, dx):
        if dy:
            btn = 4 if dy > 0 else 5
            for _ in range(min(50, abs(int(dy)))):
                xtst.XTestFakeButtonEvent(self.display, btn, 1, 0)
                xtst.XTestFakeButtonEvent(self.display, btn, 0, 0)
        if dx:
            btn = 6 if dx < 0 else 7
            for _ in range(min(50, abs(int(dx)))):
                xtst.XTestFakeButtonEvent(self.display, btn, 1, 0)
                xtst.XTestFakeButtonEvent(self.display, btn, 0, 0)
        self.sync()
        return dy, dx

    def pointer(self):
        root_ret = Window()
        child_ret = Window()
        rx = ctypes.c_int()
        ry = ctypes.c_int()
        wx = ctypes.c_int()
        wy = ctypes.c_int()
        mask = ctypes.c_uint()
        ok = x11.XQueryPointer(
            self.display,
            self.root,
            ctypes.byref(root_ret),
            ctypes.byref(child_ret),
            ctypes.byref(rx),
            ctypes.byref(ry),
            ctypes.byref(wx),
            ctypes.byref(wy),
            ctypes.byref(mask),
        )
        if not ok:
            return {"x": 0, "y": 0, "window": 0}
        return {"x": rx.value, "y": ry.value, "window": int(child_ret.value)}

    def top_window(self):
        """Topmost direct child of the root window (no window manager)."""
        root_ret = Window()
        parent_ret = Window()
        children = ctypes.POINTER(Window)()
        count = ctypes.c_uint()
        ok = x11.XQueryTree(
            self.display,
            self.root,
            ctypes.byref(root_ret),
            ctypes.byref(parent_ret),
            ctypes.byref(children),
            ctypes.byref(count),
        )
        if not ok or not count.value:
            if children:
                x11.XFree(children)
            return int(self.root)
        top = int(children[count.value - 1])
        x11.XFree(children)
        return top

    def focus_under_pointer(self):
        """Focus the top-level window under the pointer (no window manager)."""
        win = self.pointer().get("window") or int(self.root)
        if win == int(self.root):
            win = self.top_window()
        x11.XSetInputFocus(self.display, Window(win), 2, 0)  # RevertToParent
        self.sync()
        return win

    def focus_top(self):
        win = self.top_window()
        x11.XSetInputFocus(self.display, Window(win), 2, 0)
        self.sync()
        return win

    def ensure_focus(self):
        """Keep an existing click focus; only focus the top window if none."""
        win = Window()
        revert = ctypes.c_int()
        x11.XGetInputFocus(self.display, ctypes.byref(win), ctypes.byref(revert))
        current = int(win.value)
        # 0 = None, 1 = PointerRoot; neither is a usable input target.
        if current in (0, 1, int(self.root)):
            return self.focus_top()
        return current

    def type_text(self, text):
        typed = 0
        skipped = []
        # Typing needs a focus window. Without a WM nothing may be focused.
        self.ensure_focus()
        for ch in text:
            try:
                if ch == "\n":
                    self.tap("Return")
                elif ch == "\t":
                    self.tap("Tab")
                elif ch in SHIFT_CHARS:
                    self.tap(SHIFT_CHARS[ch], shift=True)
                elif ch in PLAIN_CHARS:
                    self.tap(PLAIN_CHARS[ch])
                elif ch.isalpha() and ch.isupper():
                    self.tap(ch.lower(), shift=True)
                elif ch.isalnum() or ch == " ":
                    self.tap(ch.lower() if ch.isalpha() else ch)
                else:
                    skipped.append(ch)
                    continue
                typed += 1
            except Exception:
                skipped.append(ch)
        return typed, "".join(skipped)

    def key_combo(self, combo):
        parts = [p.strip().lower() for p in combo.replace(" ", "").split("+") if p.strip()]
        if not parts:
            raise ValueError("empty key combo")
        mods = []
        keys = []
        for part in parts:
            if part in MODIFIERS:
                mods.append(MODIFIERS[part])
            elif part in NAMED_KEYS:
                keys.append(NAMED_KEYS[part])
            elif len(part) == 1:
                if part.isalpha() and part.isupper():
                    keys.append(part.lower())
                    if "Shift_L" not in mods:
                        mods.append("Shift_L")
                else:
                    keys.append(part)
            elif part in ("f1", "f2", "f3", "f4", "f5", "f6", "f7", "f8", "f9", "f10", "f11", "f12"):
                keys.append(part.upper())
            else:
                raise ValueError("unknown key: %s" % part)
        if not keys:
            keys = mods[:]
            mods = []
        self.ensure_focus()
        for m in mods:
            self.key(m, True)
        for k in keys:
            self.key(k, True)
        self.sync()
        time.sleep(0.03)
        for k in reversed(keys):
            self.key(k, False)
        for m in reversed(mods):
            self.key(m, False)
        self.sync()
        return combo

    def screenshot(self):
        """Capture the whole display and return a base64 PNG with cursor marker."""
        ptr = x11.XGetImage(
            self.display,
            self.root,
            0,
            0,
            self.width,
            self.height,
            ALL_PLANES,
            ZPIXMAP,
        )
        if not ptr:
            raise RuntimeError("XGetImage failed")
        try:
            img = ctypes.cast(ptr, ctypes.POINTER(XImage)).contents
            w = int(img.width)
            h = int(img.height)
            if w <= 0 or h <= 0 or not img.data:
                raise RuntimeError("empty XImage")
            stride = int(img.bytes_per_line)
            raw = ctypes.string_at(img.data, stride * h)
            bpp = int(img.bits_per_pixel)
            rgb = bytearray(w * h * 3)
            if (
                bpp == 32
                and int(img.byte_order) == 0
                and int(img.red_mask) == 0xFF0000
                and int(img.green_mask) == 0xFF00
                and int(img.blue_mask) == 0xFF
            ):
                # Xvfb's usual layout: little-endian B,G,R,X.
                for y in range(h):
                    row = raw[y * stride : y * stride + w * 4]
                    base = y * w * 3
                    rgb[base : base + w * 3 : 3] = row[2::4]
                    rgb[base + 1 : base + w * 3 : 3] = row[1::4]
                    rgb[base + 2 : base + w * 3 : 3] = row[0::4]
            elif bpp == 24:
                for y in range(h):
                    row = raw[y * stride : y * stride + w * 3]
                    base = y * w * 3
                    rgb[base : base + w * 3 : 3] = row[2::3]
                    rgb[base + 1 : base + w * 3 : 3] = row[1::3]
                    rgb[base + 2 : base + w * 3 : 3] = row[0::3]
            else:
                # Generic fallback for unusual visual masks.
                shift = lambda mask: (mask & -mask).bit_length() - 1 if mask else 0
                rshift, gshift, bshift = shift(int(img.red_mask)), shift(int(img.green_mask)), shift(int(img.blue_mask))
                step = max(1, bpp // 8)
                fmt = "<I" if int(img.byte_order) == 0 else ">I"
                for y in range(h):
                    row_start = y * stride
                    base = y * w * 3
                    for x in range(w):
                        off = row_start + x * step
                        if step >= 4:
                            v = struct.unpack_from(fmt, raw, off)[0]
                        elif step == 3:
                            v = raw[off] | (raw[off + 1] << 8) | (raw[off + 2] << 16)
                        elif step == 2:
                            v = raw[off] | (raw[off + 1] << 8)
                        else:
                            v = raw[off]
                        p = base + x * 3
                        rgb[p] = (v & int(img.red_mask)) >> rshift
                        rgb[p + 1] = (v & int(img.green_mask)) >> gshift
                        rgb[p + 2] = (v & int(img.blue_mask)) >> bshift
            # --- add cursor marker using XQueryPointer ---
            # Get the current pointer position relative to the root window
            root_ret = Window()
            child_ret = Window()
            rx = ctypes.c_int()
            ry = ctypes.c_int()
            wx = ctypes.c_int()
            wy = ctypes.c_int()
            mask = ctypes.c_uint()
            ok = x11.XQueryPointer(
                self.display,
                self.root,
                ctypes.byref(root_ret),
                ctypes.byref(child_ret),
                ctypes.byref(rx),
                ctypes.byref(ry),
                ctypes.byref(wx),
                ctypes.byref(wy),
                ctypes.byref(mask),
            )
            cx = cy = None
            if ok:
                cx, cy = rx.value, ry.value
                # draw a 15x15 thick cross marker at the cursor position
                # (s=7 gives 15 pixels total: 7 up, 1 middle, 7 down)
                s = 7
                # Vertical line
                for dy in range(-s, s + 1):
                    nx, ny = cx, cy + dy
                    if 0 <= nx < w and 0 <= ny < h:
                        rgb[ny * w * 3 + nx * 3] = 255     # R
                        rgb[ny * w * 3 + nx * 3 + 1] = 0   # G
                        rgb[ny * w * 3 + nx * 3 + 2] = 0   # B
                # Horizontal line
                for dx in range(-s, s + 1):
                    nx, ny = cx + dx, cy
                    if 0 <= nx < w and 0 <= ny < h:
                        rgb[ny * w * 3 + nx * 3] = 255     # R
                        rgb[ny * w * 3 + nx * 3 + 1] = 0   # G
                        rgb[ny * w * 3 + nx * 3 + 2] = 0   # B
                # Optional: draw a small filled rectangle at the hotspot (cursor tip)
                # Tip is at (cx, cy); draw a 3x3 square
                for dy in range(-1, 2):
                    for dx in range(-1, 2):
                        nx, ny = cx + dx, cy + dy
                        if 0 <= nx < w and 0 <= ny < h:
                            rgb[ny * w * 3 + nx * 3] = 200     # R (slightly dimmer)
                            rgb[ny * w * 3 + nx * 3 + 1] = 0   # G
                            rgb[ny * w * 3 + nx * 3 + 2] = 0   # B
            # ------------------------------------------------
            return base64.b64encode(_png(w, h, rgb)).decode("ascii"), w, h, cx, cy
        finally:
            x11.XDestroyImage(ptr)

    def close(self):
        try:
            x11.XCloseDisplay(self.display)
        except Exception:
            pass


def main():
    name = os.environ.get("DISPLAY", "")
    if len(sys.argv) > 2 and sys.argv[1] == "--display":
        name = sys.argv[2]
    try:
        dev = X11(name)
    except Exception as exc:
        print(json.dumps({"ok": False, "error": str(exc)}), flush=True)
        return 1

    print(
        json.dumps({"ok": True, "ready": True, "width": dev.width, "height": dev.height}),
        flush=True,
    )

    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            msg = json.loads(line)
        except Exception:
            print(json.dumps({"ok": False, "error": "invalid json"}), flush=True)
            continue
        op = msg.get("op")
        try:
            if op == "move":
                x, y = dev.move(msg.get("x", 0), msg.get("y", 0))
                result = {"ok": True, "x": x, "y": y}
            elif op == "click":
                count = dev.click(msg.get("button", "left"), msg.get("count", 1))
                dev.focus_under_pointer()
                result = {"ok": True, "count": count}
            elif op == "scroll":
                dy, dx = dev.scroll(msg.get("dy", 0), msg.get("dx", 0))
                result = {"ok": True, "dy": dy, "dx": dx}
            elif op == "type":
                typed, skipped = dev.type_text(str(msg.get("text", "")))
                result = {"ok": True, "typed": typed, "skipped": skipped}
            elif op == "key":
                combo = dev.key_combo(str(msg.get("key", "")))
                result = {"ok": True, "key": combo}
            elif op == "focus":
                win = dev.focus_under_pointer()
                result = {"ok": True, "window": win}
            elif op == "focus_top":
                win = dev.focus_top()
                result = {"ok": True, "window": win}
            elif op == "info":
                p = dev.pointer()
                result = {
                    "ok": True,
                    "x": p["x"],
                    "y": p["y"],
                    "width": dev.width,
                    "height": dev.height,
                }
            elif op == "screenshot":
                png, w, h, cx, cy = dev.screenshot()
                result = {
                    "ok": True,
                    "png": png,
                    "width": w,
                    "height": h,
                    "x": cx,
                    "y": cy,
                }
            elif op == "quit":
                print(json.dumps({"ok": True}), flush=True)
                break
            else:
                result = {"ok": False, "error": "unknown op: %s" % op}
        except Exception as exc:
            result = {"ok": False, "error": str(exc)}
        print(json.dumps(result), flush=True)

    dev.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
