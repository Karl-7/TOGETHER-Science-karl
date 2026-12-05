# Pilot proposal: one Atech kit, many executable lessons

A proposal for discussion. No agreement, endorsement or commitment exists between Atech and TOGETHER Science, and nothing here should be read as one. Facts about Atech come from its public pages, retrieved on 5 December 2026. Facts about TOGETHER Science link to the file in this repository that supports them.

## Why this fits

Atech's [education page](https://atech.dev/education) announces school workshops in Hellerup, Denmark (23 February 2027) and Täby, Sweden (8 to 12 March 2027), and a 2027/28 course for a limited number of schools with class kits, teacher training and ready-to-teach lessons.

TOGETHER Science is built to sit beside that programme as the lesson layer. Each lesson is a portable package that the compiler checks against the instrument on the desk, that records evidence with its source always labelled, and that a teacher can adapt and share without writing code or firmware. Every validated lesson adds classroom value to a kit the school already owns.

## The offer

A small joint trial with one willing educator or school, Atech and TOGETHER Science, using one station: a 10-port board with the Distance Sensor ([kit-bom.md](kit-bom.md)).

| Order | Lesson | What it needs | Status today |
|---|---|---|---|
| 1 | **How repeatable is the sensor at different distances?** ([teacher activity](../teacher/first-lesson.md)) | Stock firmware. The lesson needs 2 readings per second; the stock firmware was measured at 2.00 Hz ([evidence](../../../evidence/conformance/2026-12-04-distance-min-static.json)). | The package validates and runs on labelled rehearsal data. The first measured classroom run is the next step. |
| 2 | **The 64-pixel lab: what can a depth sensor see?** | A custom streaming firmware profile ([firmware/stream-tof](../../../firmware/stream-tof)) that builds and validates but has not yet run on a board. | Offered only after that firmware is flashed and its rate is measured on hardware. |

Lesson 1 comes first because it works with the hardware exactly as it ships. Lesson 2 shows the marginal value of the same kit: a second, very different concept with no new hardware.

## Who does what

| Area | TOGETHER Science | Atech (if interested) | Educator or school |
|---|---|---|---|
| Setup | Prepares and checks each station, installs the lessons, writes the setup card | Advises on board, firmware and module questions | Chooses the class, room and time |
| Content | Maintains the packages and fixes problems found | Reviews the streaming firmware profile before Lesson 2 | Adapts the lesson to the class and approves it |
| During the trial | First contact for software questions, present or reachable during lessons | Routes hardware faults through its normal support | Teaches; logs preparation time and feedback |

Kit supply, pricing and any use of the Atech name are Atech's decisions. No prices beyond Atech's published USD figures are assumed, and SEK prices are unknown ([kit-bom.md](kit-bom.md)).

## What we would measure

- **Time to first experiment.** Minutes from opening the lesson on a set-up station to the first trial that passes the quality checks, per group.
- **Failure rate.** Share of group sessions that do not reach a valid trial within the lesson, with the cause recorded (connection, setup, software, sensor).
- **Teacher preparation time.** Minutes the teacher spends before each lesson, self-logged.
- **Teacher feedback.** A short structured conversation after each lesson: what worked, what they changed, and whether they would teach it again.

Success criteria are agreed with the educator before the trial starts. Results are reported as they are, including a null result.

## Testing with students, responsibly

The measures above concern setup and teaching effort. Any claim about learning needs more, agreed in advance with the school:

- Approval from school leadership, a teacher present throughout, and information and consent for guardians where school policy or law requires it. Students can opt out without consequence.
- No personal data in the product. Groups use made-up names and runs stay on the device. Any survey is anonymous and minimal, with retention agreed beforehand under GDPR.
- Learning outcomes and a comparison (for example the school's usual material for the same topic) chosen before the trial, not after.
- An ethics review if results are to be published as research.
- The activity itself is a stationary card on a table, measured by the sensor, under the teacher's supervision.

## Fit with the spring 2027 workshops

If Atech is interested, Lesson 1 could be offered as an optional activity at one of the announced spring workshops, or trialled with a school ahead of the 2027/28 course. Timing, format and audience are Atech's to decide.

## Open questions for Atech

1. Under what terms may schools and an educational package use the published module 3D files ([assets-licence.md](assets-licence.md))?
2. What wording may the product use to state compatibility with Atech modules?
3. Would Atech review, or provide, a firmware profile that streams all 64 distance zones with device timestamps?
4. How are breaking changes in the pre-release Python SDK (currently 1.0.0a16 on PyPI) announced?
5. Who owns lessons that teachers write for Atech kits, and may they be shared openly?

Risks and their mitigations are in [risk-register.md](risk-register.md). The technical handoff for adding modules and lessons is in [extension-guide.md](extension-guide.md).
