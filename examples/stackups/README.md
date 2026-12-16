# Example stackups

Load any of these files with **Import JSON** (schema `lordoftheohms/stackup@1`).

## PCBWay 4-layer FPC (`pcbway-fpc-4l-P<n>-<total>um.json`)

The twelve stackups P1 to P12 of the "4 Layers FPC Stackup" table on
<https://www.pcbway.com/pcb_prototype/Stack_up_for_FPC.html>. They were transcribed from the page and the layer sums
checked against the stated totals. The `<total>` in the file name and in the stackup name is PCBWay's stated total,
which counts base copper. The files use finished copper on the outer layers, so their layer sum is 12 µm thicker (6 µm of
plating on each outer layer, in all twelve).

Layer roles follow the study they were made for: L1 GND (plane), L2 signal, L3 GND (plane), L4 signal. Change the
roles in the app if your assignment is different.

Modelling choices (the page gives thicknesses only):

- er 3.3 for polyimide (PI) and er 3.5 for every adhesive, pure gum and coverlay adhesive. PCBWay says that "the DK
  with glue is 3.5, and the DK without glue is 3.3", and also that the value "is not absolute".
- tanδ 0.01 on every dielectric. This is a **placeholder**: PCBWay gives no loss tangent, so treat any dielectric loss
  computed from these files as an assumption.
- Outer copper (L1, L4) uses the **finished** thickness from the page (base plus plating). Inner copper (L2, L3) uses
  the base foil.
- Adhesive layers listed as 0 µm are left out.
- `embeds: true` on the pure gum and the coverlay adhesive. These layers keep their nominal thickness, and adjacent
  signal copper sinks into them. `embeds` is off on the clad adhesive between a copper foil and its PI film (`core`)
  and on the PI. This is the "pressed" variant. Where the adhesive is not thicker than the copper it embeds (for
  example a 15 µm coverlay adhesive over 18 µm finished L4), the solver keeps no adhesive over the trace and warns.
  For the "nominal" variant, set `embeds` off everywhere: then each layer keeps its full thickness over the trace.
- No solder mask (t = 0). Rectangular etch.
