#!/usr/bin/env python3
"""Struct virtual pointer + keyboard (Linux uinput, stdlib only).

Newline-delimited JSON on stdin. Commands:
  {"op":"move","x":0..65535,"y":0..65535}
  {"op":"click","button":"left|right|middle","count":1}
  {"op":"scroll","dy":-3,"dx":0}
  {"op":"key","key":"ctrl+s"}
  {"op":"type","text":"hello"}
  {"op":"info"}
  {"op":"quit"}

The caller maps screen pixels to the 0..65535 absolute range; this file only
speaks device units so it stays independent of the display layout.
"""
import fcntl, json, os, signal, struct, sys, time

EV_SYN, EV_KEY, EV_REL, EV_ABS = 0, 1, 2, 3
SYN_REPORT = 0
REL_X, REL_Y, REL_WHEEL, REL_HWHEEL = 0, 1, 8, 6
ABS_X, ABS_Y = 0, 1
BTN_LEFT, BTN_RIGHT, BTN_MIDDLE = 0x110, 0x111, 0x112
ABS_MAX = 65535

UI_SET_EVBIT = 0x40045564
UI_SET_KEYBIT = 0x40045565
UI_SET_RELBIT = 0x40045566
UI_SET_ABSBIT = 0x40045567
UI_DEV_CREATE = 0x5501
UI_DEV_DESTROY = 0x5502
UI_DEV_SETUP = 0x405c5503
UI_ABS_SETUP = 0x401c5504

# Linux input keycodes (US layout).
LETTERS = {
    'q': 16, 'w': 17, 'e': 18, 'r': 19, 't': 20, 'y': 21, 'u': 22, 'i': 23,
    'o': 24, 'p': 25, 'a': 30, 's': 31, 'd': 32, 'f': 33, 'g': 34, 'h': 35,
    'j': 36, 'k': 37, 'l': 38, 'z': 44, 'x': 45, 'c': 46, 'v': 47, 'b': 48,
    'n': 49, 'm': 50,
}
DIGITS = {'1': 2, '2': 3, '3': 4, '4': 5, '5': 6, '6': 7, '7': 8, '8': 9, '9': 10, '0': 11}
PUNCT = {
    '-': 12, '=': 13, '[': 26, ']': 27, '\\': 43, ';': 39, "'": 40,
    ',': 51, '.': 52, '/': 53, '`': 41, ' ': 57, '\n': 28, '\t': 15,
}
SHIFTED = {
    '!': '1', '@': '2', '#': '3', '$': '4', '%': '5', '^': '6', '&': '7', '*': '8',
    '(': '9', ')': '0', '_': '-', '+': '=', '{': '[', '}': ']', '|': '\\',
    ':': ';', '"': "'", '<': ',', '>': '.', '?': '/', '~': '`',
}
BASE = {**LETTERS, **DIGITS, **PUNCT}
KEYMAP = {ch: (code, False) for ch, code in BASE.items()}
for ch in 'abcdefghijklmnopqrstuvwxyz':
    KEYMAP[ch.upper()] = (LETTERS[ch], True)
for ch, base in SHIFTED.items():
    KEYMAP[ch] = (BASE[base], True)

NAMED = {
    'enter': 28, 'return': 28, 'tab': 15, 'space': 57, 'backspace': 14,
    'delete': 111, 'del': 111, 'esc': 1, 'escape': 1,
    'up': 103, 'down': 108, 'left': 105, 'right': 106,
    'home': 102, 'end': 107, 'pageup': 104, 'pagedown': 109, 'insert': 110,
    'ctrl': 29, 'control': 29, 'alt': 56, 'shift': 42, 'super': 125, 'meta': 125,
}
for i in range(1, 13):
    NAMED['f%d' % i] = 58 + i  # KEY_F1=59 ... KEY_F12=88 (KEY_F10=68, F11=87)
NAMED['f10'] = 68
NAMED['f11'] = 87
NAMED['f12'] = 88
MODS = {29, 42, 56, 125}
BUTTONS = {'left': BTN_LEFT, 'right': BTN_RIGHT, 'middle': BTN_MIDDLE}


def emit(fd, etype, code, value):
    os.write(fd, struct.pack('llHHi', 0, 0, etype, code, value))


def sync(fd):
    emit(fd, EV_SYN, SYN_REPORT, 0)


def create_device(name, ev_bits, key_bits, rel_bits, abs_bits):
    fd = os.open('/dev/uinput', os.O_WRONLY | os.O_NONBLOCK)
    setup = struct.pack('HHHH', 0x03, 0x1234, 0x5678, 1) + name.encode()[:80].ljust(80, b'\0') + struct.pack('I', 0)
    fcntl.ioctl(fd, UI_DEV_SETUP, setup)
    for ev in ev_bits:
        fcntl.ioctl(fd, UI_SET_EVBIT, ev)
    for key in key_bits:
        fcntl.ioctl(fd, UI_SET_KEYBIT, key)
    for axis in rel_bits:
        fcntl.ioctl(fd, UI_SET_RELBIT, axis)
    for axis in abs_bits:
        fcntl.ioctl(fd, UI_SET_ABSBIT, axis)
        fcntl.ioctl(fd, UI_ABS_SETUP, struct.pack('H2xiiiiii', axis, 0, 0, ABS_MAX, 0, 0, 0))
    fcntl.ioctl(fd, UI_DEV_CREATE)
    return fd


def press(fd, code, down):
    emit(fd, EV_KEY, code, 1 if down else 0)


def release(fd, code):
    press(fd, code, False)


class Input:
    def __init__(self):
        keycodes = set(BASE.values()) | set(NAMED.values()) | {42}
        # The pointer and keyboard are separate devices so udev/libinput
        # classify each one correctly.
        self.pointer = create_device(
            'Struct Virtual Pointer',
            (EV_SYN, EV_KEY, EV_REL, EV_ABS),
            tuple(BUTTONS.values()),
            (REL_X, REL_Y, REL_WHEEL, REL_HWHEEL),
            (ABS_X, ABS_Y),
        )
        self.keyboard = create_device(
            'Struct Virtual Keyboard',
            (EV_SYN, EV_KEY),
            tuple(keycodes),
            (),
            (),
        )
        time.sleep(0.12)

    def move(self, x, y):
        x = max(0, min(ABS_MAX, int(round(x))))
        y = max(0, min(ABS_MAX, int(round(y))))
        emit(self.pointer, EV_ABS, ABS_X, x)
        emit(self.pointer, EV_ABS, ABS_Y, y)
        sync(self.pointer)
        return x, y

    def click(self, button, count):
        btn = BUTTONS.get(button)
        if btn is None:
            raise ValueError('unknown button: %s' % button)
        count = max(1, min(3, int(count)))
        for _ in range(count):
            press(self.pointer, btn, True)
            sync(self.pointer)
            time.sleep(0.02)
            press(self.pointer, btn, False)
            sync(self.pointer)
            time.sleep(0.04)
        return count

    def drag(self, x1, y1, x2, y2, button):
        btn = BUTTONS.get(button)
        if btn is None:
            raise ValueError('unknown button: %s' % button)
        self.move(x1, y1)
        time.sleep(0.03)
        press(self.pointer, btn, True)
        sync(self.pointer)
        steps = 14
        for i in range(1, steps + 1):
            t = i / steps
            self.move(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t)
            time.sleep(0.012)
        press(self.pointer, btn, False)
        sync(self.pointer)
        return x2, y2

    def scroll(self, dy, dx):
        if dy:
            emit(self.pointer, EV_REL, REL_WHEEL, max(-127, min(127, int(dy))))
        if dx:
            emit(self.pointer, EV_REL, REL_HWHEEL, max(-127, min(127, int(dx))))
        sync(self.pointer)
        return dy, dx

    def tap(self, code, shift=False):
        if shift:
            press(self.keyboard, 42, True)
        press(self.keyboard, code, True)
        sync(self.keyboard)
        time.sleep(0.006)
        press(self.keyboard, code, False)
        sync(self.keyboard)
        if shift:
            press(self.keyboard, 42, False)
            sync(self.keyboard)
        time.sleep(0.006)

    def type_text(self, text):
        typed = 0
        skipped = []
        for ch in text:
            entry = KEYMAP.get(ch)
            if entry is None:
                skipped.append(ch)
                continue
            self.tap(entry[0], entry[1])
            typed += 1
        return typed, ''.join(skipped)

    def key_combo(self, combo):
        parts = [p.strip().lower() for p in combo.replace(' ', '').split('+') if p.strip()]
        if not parts:
            raise ValueError('empty key combo')
        codes, mods = [], []
        for p in parts:
            if p in ('ctrl', 'control', 'alt', 'shift', 'super', 'meta'):
                mods.append(NAMED[p])
            elif p in NAMED:
                codes.append(NAMED[p])
            elif len(p) == 1 and p in KEYMAP:
                code, shift = KEYMAP[p]
                codes.append(code)
                if shift and 42 not in mods:
                    mods.append(42)
            else:
                raise ValueError('unknown key: %s' % p)
        if not codes:
            # A modifier alone: tap it.
            codes = mods[:]
            mods = []
        for m in mods:
            press(self.keyboard, m, True)
        for c in codes:
            press(self.keyboard, c, True)
        sync(self.keyboard)
        time.sleep(0.03)
        for c in reversed(codes):
            press(self.keyboard, c, False)
        for m in reversed(mods):
            press(self.keyboard, m, False)
        sync(self.keyboard)
        return combo

    def close(self):
        try:
            for code in set(NAMED.values()) | set(BASE.values()) | set(BUTTONS.values()) | MODS:
                press(self.pointer, code, False)
                press(self.keyboard, code, False)
            sync(self.pointer); sync(self.keyboard)
        except Exception:
            pass
        for fd in (self.pointer, self.keyboard):
            try:
                fcntl.ioctl(fd, UI_DEV_DESTROY)
            except Exception:
                pass
            try:
                os.close(fd)
            except Exception:
                pass


def main():
    try:
        dev = Input()
    except Exception as e:
        print(json.dumps({'ok': False, 'error': 'uinput unavailable: %s' % e}), flush=True)
        return 1
    print(json.dumps({'ok': True, 'device': 'struct-computer-use', 'absMax': ABS_MAX}), flush=True)

    def stop(_signum, _frame):
        dev.close()
        os._exit(0)

    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGINT, stop)

    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            msg = json.loads(line)
            op = msg.get('op')
            if op == 'move':
                x, y = dev.move(msg.get('x', 0), msg.get('y', 0))
                res = {'ok': True, 'x': x, 'y': y}
            elif op == 'click':
                count = dev.click(str(msg.get('button', 'left')).lower(), msg.get('count', 1))
                res = {'ok': True, 'count': count}
            elif op == 'drag':
                x, y = dev.drag(msg.get('x1', 0), msg.get('y1', 0), msg.get('x2', 0), msg.get('y2', 0), str(msg.get('button', 'left')).lower())
                res = {'ok': True, 'x': x, 'y': y}
            elif op == 'scroll':
                dy, dx = dev.scroll(msg.get('dy', 0), msg.get('dx', 0))
                res = {'ok': True, 'dy': dy, 'dx': dx}
            elif op == 'key':
                combo = dev.key_combo(str(msg.get('key', '')))
                res = {'ok': True, 'key': combo}
            elif op == 'type':
                typed, skipped = dev.type_text(str(msg.get('text', '')))
                res = {'ok': True, 'typed': typed, 'skipped': skipped}
            elif op == 'info':
                res = {'ok': True, 'device': 'struct-computer-use', 'absMax': ABS_MAX}
            elif op == 'quit':
                break
            else:
                res = {'ok': False, 'error': 'unknown op: %s' % op}
        except Exception as e:
            res = {'ok': False, 'error': str(e)}
        print(json.dumps(res), flush=True)
    dev.close()
    return 0


if __name__ == '__main__':
    sys.exit(main())
