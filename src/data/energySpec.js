/* The Energy page's device list, built from every `energy_*` element in
   home-assistant/energy.yaml (in file order — same pattern as the home page's
   tile_* quick controls). Adding a monitored device is a YAML-only change. */
import energySpec from "../../home-assistant/energy.yaml";

export const energyDevices = (energySpec.elements ?? [])
  .filter((element) => typeof element.id === "string" && element.id.startsWith("energy_"))
  .map((element) => ({
    id: element.id,
    name: element.label ?? element.id,
    icon: element.icon ?? "bolt",
    powerEntity: element.power ?? null,
    energyEntity: element.energy ?? null,
  }));
