/**
 * FRC Shooter Calculator - Constants
 * Physics constants, motor specifications, and parameter configuration
 */

// Physics Constants
const GRAVITY = 9.81;
const AIR_DENSITY = 1.225; // kg/m^3
const NOMINAL_BATTERY_VOLTAGE = 12.0; // FRC standard battery voltage for motor specs

// Display Constants
const PIXELS_PER_METER = 50;

// Default Electrical Resistance Values (Ohms) - Now user-configurable via UI
const DEFAULT_R_SHARED = 0.02; // Battery Internal (0.018) + Main Breaker (0.002)
const DEFAULT_R_BRANCH = 0.008; // 12AWG Branch Circuit ~1.5m + Connectors

// Motor Data from CTR Report (Page 8 & 9), free speed extrapolated from torque-speed curves
const MOTOR_DATA = {
  kraken_foc: {
    kt: 0.01981,
    stall: 9.36,
    free: 5784,
    peakEff: 0.842,
    stallCurrent: 476.1,
  },
  kraken: {
    kt: 0.01926,
    stall: 7.16,
    free: 6065,
    peakEff: 0.856,
    stallCurrent: 374.38,
  },
  falcon_foc: {
    kt: 0.01833,
    stall: 7.27,
    free: 6175,
    peakEff: 0.835,
    stallCurrent: 400.06,
  },
  falcon: {
    kt: 0.01817,
    stall: 5.34,
    free: 6380,
    peakEff: 0.839,
    stallCurrent: 297.45,
  },
  vortex: {
    kt: 0.01546,
    stall: 5.96,
    free: 6784,
    peakEff: 0.726,
    stallCurrent: 391.09,
  },
  neo: {
    kt: 0.01957,
    stall: 4.2,
    free: 5676,
    peakEff: 0.841,
    stallCurrent: 216.27,
  },
};

// Input element IDs for syncing
const INPUT_IDS = [
  "ballMass",
  "motorCount",
  "gearRatio",
  "gearboxEff",
  "moi",
  "targetRpm",
  "idleRpm",
  "angle",
  "bps",
  "targetX",
  "targetY",
  "hoopDia",
  "currentLimit",
  "burstCount",
  "ballDia",
  "ratio",
  "designOD",
  "designWidth",
  "effVelocity",
  "sysVoltage",
  "feederSpeed",
  "simDriveLoad",
  "ballInertiaType",
  "burstsPerMatch",
  "spinUpCurrentLimit",
  "magnusCoeff",
  "magnusCap",
  "dragCoeff",
  "wheelDia",
  "etaE",
  "rShared",
  "rBranch",
];

// Parameter configuration for labels and tooltips
const PARAM_CONFIG = {
  shooterType: {
    label: "Type",
    tooltip:
      "Defines the mechanical interaction. Hoods generate backspin via rolling against a wall. Top Rollers use speed differential.",
  },
  effVelocity: {
    label: "Speed Transfer Ratio",
    tooltip:
      "Ratio of ball exit speed to wheel surface speed. Models how much the ball 'grips' vs 'slides' at contact. Sticky Colson wheels ~0.7-0.8, slick polyurethane ~0.5-0.6, compliant wheels ~0.6-0.75. Does NOT affect flywheel energy drain (see Energy Transfer Eff).",
  },
  ratio: {
    label: "Top/Bottom Speed Ratio",
    tooltip:
      "Ratio of Top Roller surface speed to Bottom Roller surface speed. 1.0 is equal (no spin). < 1.0 is backspin.",
  },
  feederSpeed: {
    label: "Feeder Speed (m/s)",
    tooltip:
      "Velocity of ball entering the shooter. Reduces load on flywheel.",
  },
  motorPreset: {
    label: "Motor Model",
    tooltip:
      "Select the motor type to use its specific Torque/RPM/Efficiency curves. 'FOC' variants are more efficient.",
  },
  motorCount: {
    label: "Num Motors",
    tooltip:
      "Number of motors mechanically linked to drive the main flywheel mass.",
  },
  currentLimit: {
    label: "Stator Limit (A)",
    tooltip:
      "Software Current Limit applied to the motor controller to protect the breaker and battery.",
  },
  sysVoltage: {
    label: "Battery Open-Circuit Voltage (No-Load)",
    tooltip:
      "Open-Circuit Voltage of the battery with NO load connected. Measure with a multimeter on the disconnected battery. Fresh battery ~12.6V, depleted ~11.5V. Do NOT enter an 'under load' voltage—the calculator computes voltage sag internally using R_shared.",
  },
  simDriveLoad: {
    label: "System Base Load (A)",
    tooltip:
      "Total current draw from other active systems (Drivetrain, Intake, Feeders). Reduces available voltage.",
  },
  gearRatio: {
    label: "Gearing (Ratio : 1)",
    tooltip:
      "Gear reduction ratio. >1.0 slows the wheel down but increases torque. 2.0 means motor spins 2x for 1 wheel rotation.",
  },
  gearboxEff: {
    label: "Gearbox Efficiency",
    tooltip:
      "Fraction of motor torque reaching the flywheel through the drivetrain. Planetary gearboxes ~85%, spur gears ~90-95%, HTD belt ~95%, GT2 belt ~97%. Lower = slower spin-up, higher current draw.",
  },
  rampRateNum: {
    label: "Voltage Ramp (sec)",
    tooltip: "Time to ramp from 0V to 12V. Default 0.05s protects gears.",
  },
  frictionPreset: {
    label: "Shaft Friction (N·m)",
    tooltip:
      "Constant friction torque at the output shaft from bearings, seals, and belt tension. This value does NOT scale with gear ratio (it's already at the shooter wheel). Higher friction = slower spin-up, faster coast-down, more idle power. Typical FRC shooters: 0.01-0.05 N·m.",
  },
  spinUpCurrentLimit: {
    label: "Spin Up Current Limit (A)",
    tooltip: "Stator Current limit applied during spin-up.",
  },
  moi: {
    label: "Total System MOI (kg·m²)",
    tooltip:
      "Total rotational inertia of the system. Higher MOI resists speed changes (slower spin up, less drop per shot).",
  },
  designOD: {
    label: "Max OD (m)",
    tooltip: "Outer Diameter of the flywheel ring.",
  },
  designWidth: {
    label: "Width (mm)",
    tooltip: "Thickness of the flywheel ring.",
  },
  designMat: {
    label: "Material",
    tooltip: "Material density used to calculate mass and MOI.",
  },
  targetRpm: {
    label: "Target RPM",
    tooltip:
      "Target speed for the shot. The PID controller attempts to reach this.",
  },
  idleRpm: {
    label: "Idle RPM",
    tooltip:
      "Speed to maintain while waiting. Useful for analyzing power consumption vs restart cost.",
  },
  angle: {
    label: "Launch Angle (°)",
    tooltip: "Angle of the shooter relative to the floor.",
  },
  burstCount: {
    label: "Burst Size (Balls)",
    tooltip: "Total number of balls to simulate in the sequence.",
  },
  bps: {
    label: "Balls / Second",
    tooltip:
      "Rate of fire. Higher rates give the motor less time to recover between shots.",
  },
  burstsPerMatch: {
    label: "Bursts per Match",
    tooltip:
      "How many times you plan to fire a burst during a 2:30 match. Used for total energy calc.",
  },
  ballMass: {
    label: "Ball Mass (kg)",
    tooltip: "Mass of a single game piece.",
  },
  ballDia: {
    label: "Ball Dia (m)",
    tooltip: "Diameter of the game piece.",
  },
  ballInertiaType: {
    label: "Ball Structure",
    tooltip:
      "Internal mass distribution coefficient. Solid spheres (Fuel) have lower inertia (0.4) than hollow shells (Cargo/Notes).",
  },
  targetX: {
    label: "Dist (m)",
    tooltip: "Horizontal distance from shooter to goal.",
  },
  targetY: {
    label: "Height (m)",
    tooltip: "Vertical height of the goal opening center.",
  },
  hoopDia: {
    label: "Hoop Dia (m)",
    tooltip: "Diameter of the goal opening. Used for hit detection.",
  },
  magnusCoeff: {
    label: "Magnus Coefficient",
    tooltip:
      "Multiplier for spin-induced lift (Magnus effect). Higher values increase lift from spin.",
  },
  magnusCap: {
    label: "Magnus Cap (Cl max)",
    tooltip:
      "Maximum lift coefficient. Caps the Magnus effect to prevent unrealistic trajectories.",
  },
  dragCoeff: {
    label: "Drag Coefficient (Cd)",
    tooltip:
      "Air resistance coefficient. Higher values slow the ball faster.",
  },
  wheelDia: {
    label: "Wheel Diameter (in/mm)",
    tooltip:
      "Diameter of the shooter wheel (roller). Affects surface speed and exit velocity. Units follow the main UI selector (default: inches).",
  },
  etaE: {
    label: "Energy Transfer Eff",
    tooltip:
      "Thermodynamic efficiency: how much flywheel energy loss becomes ball kinetic energy. The rest is lost to heat, vibration, and ball deformation. Soft foam balls (Cargo/Note) ~0.7-0.8, firmer balls (Fuel) ~0.85-0.9. Does NOT affect exit speed (see Speed Transfer Ratio). Lower = more RPM drop per shot.",
  },
  rShared: {
    label: "Shared Path R (milliohms)",
    tooltip:
      "Total resistance in the shared current path (Battery + Cables + Main Breaker). HOW TO MEASURE: Set multimeter to DC mΩ. Place leads on the PDP/PDH main input terminals (where battery cables connect). This measures battery internal R + cable R + breaker R together. Typical: 15-20mΩ (new battery) to 30+mΩ (aged). Default 20mΩ assumes a decent battery.",
  },
  rBranch: {
    label: "Branch Circuit R (milliohms)",
    tooltip:
      "Resistance of motor branch wiring only (PDP/PDH slot to motor power leads). Does NOT include motor coils (handled separately by motor model). HOW TO MEASURE: Disconnect motor. Set multimeter to DC mΩ. Place one lead on PDP/PDH terminal, other on motor power input wire. Measure both + and - wires, sum them. Typical: 5-15mΩ.",
  },
};
