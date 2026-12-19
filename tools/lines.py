"""Draws the line pattern used on the red backgrounds. Run from the repo root: python tools/lines.py"""
from math import sin, cos, pi

W, H = 1600, 1000


def ribbon(n, mid, tilt, amp, waves, phase, near, far, twist, opacity):
    """n lines that travel together, pinching and spreading like a ribbon turning over."""
    def y(x, i):
        u = x / W
        gap = near + (far - near) * sin(pi * twist * u + phase) 
        return mid + tilt * u + amp * sin(2 * pi * waves * u + phase) + (i - (n - 1) / 2) * gap

    out = []
    step = W / 10
    for i in range(n):
        d = f'M0 {y(0, i):.0f}'
        for k in range(10):
            a, b = k * step, (k + 1) * step
            sa, sb = ((y(x + 1, i) - y(x - 1, i)) / 2 * step / 3 for x in (a, b))
            d += f'C{a + step / 3:.0f} {y(a, i) + sa:.0f} {b - step / 3:.0f} {y(b, i) - sb:.0f} {b:.0f} {y(b, i):.0f}'
        out.append(d)
    return f'<path opacity="{opacity}" d="{"".join(out)}"/>'


svg = (
    f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}" fill="none" stroke="#fff" stroke-width="1.3">'
    + ribbon(17, 820, -560, 120, 0.9, 0.5, 4, 26, 1.7, 0.17)
    + ribbon(13, 150, 260, 90, 0.8, 2.4, 3, 22, 1.9, 0.11)
    + '</svg>'
)
open('frontend/src/styles/lines.svg', 'w', encoding='utf8', newline='\n').write(svg)
print(len(svg))
