# Case runner for the FD second reference pinned in tests/helpers/validation.ts (FD).
# Usage: python cases.py <case> <n> <params...> [box]
#   grid step d = 0.02 / n mm (n 2, 4, 8, 16 -> d 0.01, 0.005, 0.0025, 0.00125); box = grounded box width in mm (default 3)
#   off  <n> W H1 H2 er          offset stripline (planes at y = 0 and y = H1 + H2)
#   emb  <n> W H Hc er [box]     embedded microstrip (box width x 2/3 height)
#   cpwf <n> W G h er [box]      CPW, no backside metal (square box)
#   cpwg <n> W G h er [box]      conductor-backed CPW (square box)
#   cov  <n> W H er c1 er1 c2 er2 [box]  microstrip under a two-layer cover (coverlay: adhesive c1, film c2), then air
#   rec  <n> strip|micro W T H D [box]   thick rectangular strip (Dirichlet block W x T), air only: prints C_air of the
#        geometry and of the same geometry with every metal wall receded by D (Wheeler's incremental inductance),
#        and dL = 1/(c^2 eps0 C1) - 1/(c^2 eps0 C0). strip: planes H apart (trace centred); micro: substrate H,
#        then air. The box (box x b for strip, box x 2/3 box for micro) is the same for both solves: each plane is a
#        Dirichlet band whose surface sits D inside the box wall and moves onto the wall when receded. Solved on the
#        half domain (symmetry wall at the strip centre), so box is the full width.
#   lay  <n> se|odd W S T fill base g|o cover g|o [box air]  layered section, thick rectangular strip (Dirichlet block
#        W x T on the base slabs, the trace layer filled with er fill), half domain. base / cover: slabs from the trace
#        outward as t:er,t:er (mm); g = reference plane after the last slab, o = open (air of depth air, then the
#        grounded box). se: symmetry wall at the strip centre (free), C doubled; odd: pair of gap S, the symmetry wall is
#        the odd-mode electric wall (grounded), one trace solved, prints Zdiff = 2 Zodd. box = full width (default 3).
#        Every interface, W/2 and S/2 must sit on a grid line.
# Prints Z (ohm) and eeff for the grid; extrapolate in d yourself (see docs/validation.md).
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fd import *  # noqa: E402,F401,F403

which = sys.argv[1]; n = int(sys.argv[2])
if which in ('cpwg', 'cpwf'):
    W, G, h, er = [float(v) for v in sys.argv[3:7]]; d = 0.01 / n * 2
    Wd = float(sys.argv[7]) if len(sys.argv) > 7 else 3.0; Ht = Wd
    nx = int(round(Wd / d)) + 1; ny = int(round(Ht / d)) + 1; xm = Wd / 2; y0 = Ht / 2
    eps = lambda X, Y: np.where((Y < y0) & (Y > y0 - h), er, 1.0)
    def c(X, Y):
        yield near(Y, y0, d) & (np.abs(X - xm) <= W / 2 + 1e-9), 1.0
        yield near(Y, y0, d) & (np.abs(X - xm) >= W / 2 + G - 1e-9), 0.0
        if which == 'cpwg': yield near(Y, y0 - h, d), 0.0
    run(which + ' W%g G%g h%g er%g box%g' % (W, G, h, er, Wd), nx, ny, d, eps, [c], [1])
if which == 'off':
    W, H1, H2, er = [float(v) for v in sys.argv[3:7]]; d = 0.01 / n * 2
    Wd = 3; nx = int(round(Wd / d)) + 1; ny = int(round((H1 + H2) / d)) + 1; xm = Wd / 2
    eps = lambda X, Y: np.full_like(X, er)
    def c(X, Y): yield near(Y, H1, d) & (np.abs(X - xm) <= W / 2 + 1e-9), 1.0
    run('offset W%g H1 %g H2 %g' % (W, H1, H2), nx, ny, d, eps, [c], [1])
if which == 'emb':
    W, H, Hc, er = [float(v) for v in sys.argv[3:7]]; d = 0.01 / n * 2
    Wd = float(sys.argv[7]) if len(sys.argv) > 7 else 3.0; Ht = Wd * 2 / 3
    nx = int(round(Wd / d)) + 1; ny = int(round(Ht / d)) + 1; xm = Wd / 2
    eps = lambda X, Y: np.where(Y < H + Hc, er, 1.0)
    def c(X, Y): yield near(Y, H, d) & (np.abs(X - xm) <= W / 2 + 1e-9), 1.0
    run('emb W%g H%g Hc%g' % (W, H, Hc), nx, ny, d, eps, [c], [1])
if which == 'cov':
    W, H, er, c1, er1, c2, er2 = [float(v) for v in sys.argv[3:10]]; d = 0.01 / n * 2
    Wd = float(sys.argv[10]) if len(sys.argv) > 10 else 3.0; Ht = Wd * 2 / 3
    nx = int(round(Wd / d)) + 1; ny = int(round(Ht / d)) + 1; xm = Wd / 2
    eps = lambda X, Y: np.where(Y < H, er, np.where(Y < H + c1, er1, np.where(Y < H + c1 + c2, er2, 1.0)))
    def c(X, Y): yield near(Y, H, d) & (np.abs(X - xm) <= W / 2 + 1e-9), 1.0
    run('cov W%g H%g c1 %g/%g c2 %g/%g box%g' % (W, H, c1, er1, c2, er2, Wd), nx, ny, d, eps, [c], [1])
if which == 'rec':
    kind = sys.argv[3]; W, T, H, D = [float(v) for v in sys.argv[4:8]]; d = 0.01 / n * 2
    assert kind in ('strip', 'micro'), kind
    Wd = float(sys.argv[8]) if len(sys.argv) > 8 else 3.0
    Ht = H + 2 * D if kind == 'strip' else Wd * 2 / 3
    # half domain: x = 0 is the symmetry plane (free_left), grounded wall at x = Wd / 2; C doubled
    nx = int(round(Wd / 2 / d)) + 1; ny = int(round(Ht / d)) + 1; tol = 1e-9
    one = lambda X, Y: np.ones_like(X)
    def geom(r):  # r = recession (0 or D)
        y0 = D + (H - T) / 2 + r if kind == 'strip' else D + H + r  # trace base
        def c(X, Y):
            yield (X <= W / 2 - r + tol) & (Y >= y0 - tol) & (Y <= y0 + T - 2 * r + tol), 1.0
            yield Y <= D - r + tol, 0.0  # base plane band
            if kind == 'strip': yield Y >= Ht - D + r - tol, 0.0  # cover plane band
        return c
    C0 = 2 * solve(nx, ny, d, one, geom(0.0), free_left=True); C1 = 2 * solve(nx, ny, d, one, geom(D), free_left=True)
    E0 = 8.8541878128e-12; c0 = 299792458.0
    L = lambda C: 1 / (c0 ** 2 * E0 * C)
    print('rec %s W%g T%g H%g D%g box%g d=%g Ca0/eps0=%.9g Ca1/eps0=%.9g dL=%.7e H/m' % (kind, W, T, H, D, Wd, d, C0, C1, L(C1) - L(C0)))
    sys.stdout.flush()
if which == 'lay':
    mode = sys.argv[3]; W, S, T, fill = [float(v) for v in sys.argv[4:8]]; d = 0.01 / n * 2
    assert mode in ('se', 'odd'), mode
    slabs = lambda a: [tuple(float(x) for x in s.split(':')) for s in a.split(',') if s]
    base, bref, cover, cref = slabs(sys.argv[8]), sys.argv[9], slabs(sys.argv[10]), sys.argv[11]
    Wd = float(sys.argv[12]) if len(sys.argv) > 12 else 3.0; air = float(sys.argv[13]) if len(sys.argv) > 13 else 0.0
    bands = [] if bref == 'g' else [(air, 1.0)]  # bottom (y = 0) to top
    bands += base[::-1]; yb = sum(t for t, _ in bands); bands.append((T, fill)); bands += cover
    if cref != 'g': bands.append((air, 1.0))
    Ht = sum(t for t, _ in bands); ys = np.cumsum([0.0] + [t for t, _ in bands])
    xa = S / 2 if mode == 'odd' else 0.0; xb = xa + (W if mode == 'odd' else W / 2)
    for v in list(ys) + [xa, xb, Wd / 2]: assert abs(v / d - round(v / d)) < 1e-6, ('off grid', v, d)
    nx = int(round(Wd / 2 / d)) + 1; ny = int(round(Ht / d)) + 1; tol = 1e-9
    def epsfn(X, Y):
        E = np.ones_like(X)
        for (t, er), y0 in zip(bands, ys[:-1]): E = np.where((Y > y0) & (Y < y0 + t), er, E)
        return E
    def c(X, Y): yield (X >= xa - tol) & (X <= xb + tol) & (Y >= yb - tol) & (Y <= yb + T + tol), 1.0
    free = mode == 'se'; k = 2 if mode == 'se' else 1
    C = k * solve(nx, ny, d, epsfn, c, free_left=free); Ca = k * solve(nx, ny, d, lambda X, Y: np.ones_like(X), c, free_left=free)
    z = ETA / np.sqrt(C * Ca) * (1 if mode == 'se' else 2)
    print('lay %s W%g S%g T%g box%g air%g nodes %d d=%g Z=%.5f ee=%.5f' % (mode, W, S, T, Wd, air, nx * ny, d, z, C / Ca))
    sys.stdout.flush()
