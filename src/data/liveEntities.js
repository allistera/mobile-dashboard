/* Every entity the screens show, gathered from the YAML specs: the live
   connection asks Home Assistant for these only (see services/haLive.js).
   An entity shown on a screen but missing here still loads through the polls,
   but its changes don't arrive live. */
import { homeChips, homeRuntime, homeStats, homeTiles } from "./homeSpec.js";
import { rooms } from "./rooms.js";
import { cameraActions, securityAlarm, securityCameras, securityZones } from "./securitySpec.js";
import { unraidEntities, unraidStats } from "./unraidSpec.js";

const entityOf = ({ entity }) => entity;

export const liveEntities = [
  ...new Set(
    [
      entityOf(homeRuntime.outdoorTemperature),
      entityOf(homeRuntime.currentTemperature),
      entityOf(homeRuntime.targetTemperature),
      ...Object.values(homeRuntime.climateStatus).map(entityOf),
      ...Object.values(homeRuntime.mediaPlayer).map(entityOf),
      ...homeChips.map(entityOf),
      ...homeTiles.map(entityOf),
      ...homeStats.map(entityOf),
      ...unraidEntities,
      ...unraidStats.map(entityOf),
      securityAlarm.entity,
      ...securityZones.flatMap(({ sensors }) => sensors),
      ...securityCameras.map(entityOf),
      ...Object.values(cameraActions).flat().map(entityOf),
      ...rooms.flatMap((room) => [
        room.primaryLight,
        ...room.secondaryLights,
        room.tempSensor,
        room.mediaPlayer,
        room.climate,
        room.presenceSensor,
        room.sceneSelect,
      ]),
    ].filter(Boolean),
  ),
];
