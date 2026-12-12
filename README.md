# LoopBench

**Fault-finding practice for servo, hydraulic and CAN/J1939 systems, in the browser.**

LoopBench gives technicians, apprentices and engineering students realistic service jobs on simulated machines. Each job starts from a work order with a real-world fault. The trainee uses a live bench and diagnostic tools, changes drive or power-unit settings, orders repairs, and runs an acceptance test that scores the result against the job's criteria. Every run is logged on a training record that can be printed or exported.

No install and no server: it is a static web app.

> LoopBench grew out of *Iron Calibrator*, a hobby game. The old game is still in this repository's git history.

## What's inside

| Module | What the trainee does | What the model covers |
| --- | --- | --- |
| **Servo tuning** | Tune Kp, Ki, Kd on a rotary axis; watch following error and drive effort | Inertia, viscous + Coulomb friction, torque limit, discrete PID at the drive's loop rate, filtered derivative, anti-windup, encoder quantization, load and vibration torque |
| **Hydraulic axis** | Set pump compensator, relief valve and loop gains; order repairs | Pressure-compensated pump, relief valve, supply compressibility, servo-valve orifice flow, cylinder load-pressure dynamics, leakage, bulk modulus (aeration), filter restriction, end stops, relief energy loss |
| **CAN / J1939** | Measure resistance, scope the bus, capture traffic; fix ECU configuration and wiring | Termination resistance and placement, trunk length and stub limits, J1939 address claim, bit-rate mismatch, swapped CAN_H/CAN_L, ISO 11898 error counters (error-active/passive, bus-off and recovery), arbitration, bus load |

The built-in course has nine jobs, three per module, from intro to advanced. Examples: a packaging indexer after a drive swap, a press whose relief valve was set below the pump compensator, a boom test rig with air in the oil, a tractor bus taken down by a replacement ECU on the wrong bit rate.

Every simulation is deterministic, so the same settings always give the same score.

## Run it

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # physics, network and scenario tests
npm run build      # static site in dist/
```

Append `?instructor` to the URL (before the `#`) to show answer keys in each job.

## Writing scenarios

Scenarios are JSON files in [`scenarios/`](scenarios); courses in [`courses/`](courses) list them in order. A scenario holds:

- the work order, objectives and hints shown to the trainee,
- the plant or network parameters, including the fault,
- the trainee's starting settings and slider limits,
- optional **repairs** (each with downtime and a `patch` that changes the plant, e.g. `plant.bulkModulusBar`, or `network.nodes.pto.wiringSwapped`),
- **acceptance criteria** (`metric` with `max` and/or `min`),
- an answer key (`solution`), which tests use to prove the job is solvable.

The format is defined with zod in [`src/core/scenario.ts`](src/core/scenario.ts). Check a new file with the in-app **Scenario checker**, or run `npm run validate-scenarios`. The test suite fails if any scenario passes in its starting state, if its answer key fails, or if the key orders a repair the fault does not need.

Available metrics: `overshootPct`, `settlingTime`, `riseTime`, `steadyStateErrorDeg`, `steadyStateErrorMm`, `iaeDegS`, `iaeMmS`, `saturationPct`, `peakSupplyBar`, `reliefLossPct`, `endStopHits`, `minDeliveryPct`, `errorFramesPerSec`, `resistanceOhms`, `busLoadPct`, `addressConflicts`, `busOffEvents`, `unnecessaryRepairs`, `downtimeMin`.

## Project layout

```
src/core/        simulation and assessment, no DOM: usable from Node or a worker
  servo.ts       rotary servo axis + discrete PID
  hydraulics.ts  pump, relief, servo valve, cylinder
  can.ts         CAN/J1939 network and traffic model
  scenario.ts    scenario and course schema
  assessment.ts  metrics → criterion checks → pass/fail and score
  attempt.ts     applies repairs and settings, evaluates an attempt
src/app/         React UI: jobs, live benches, diagnostic tools, training record, scenario checker
scenarios/       job definitions (JSON)
courses/         course definitions (JSON)
test/            vitest suites, incl. analytic checks of the servo model
```

## Scope and limits

LoopBench is a training tool. Its models are built to behave like the real systems for fault-finding and tuning practice, and the servo model is checked against closed-form second-order results, but the models are simplified lumped-parameter physics. Do not use them to size components or to set gains on a real machine.

Training records live in the browser's local storage. Export them as JSON or CSV to keep or hand in.

## Roadmap

- Instructor accounts, cohorts and a results dashboard (the progress store is behind an interface for this).
- xAPI / SCORM export for learning management systems.
- More modules: VFD/induction motor commissioning, PLC I/O fault-finding, pneumatics.
- Randomised fault variants per trainee, so answers cannot be shared.

## License

MIT, see [LICENSE](LICENSE).
