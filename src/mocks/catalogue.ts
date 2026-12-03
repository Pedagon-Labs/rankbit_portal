import {
  subjects,
  type Chapter,
  type Paper,
  type ReviewedQuestion,
} from "../types";
import { defaultMarking } from "../features/assessment/engine";
const names = [
  ["Kinematics", "Current Electricity", "Waves"],
  ["Chemical Bonding", "Atomic Structure", "Solutions"],
  ["Sequences and Series", "Coordinate Geometry", "Limits and Derivatives"],
];
export const chapters: Chapter[] = subjects.flatMap((subject, s) =>
  names[s].map((name, i) => ({ id: s + "-" + i, subject, name })),
);
export const years = [2026, 2025, 2024, 2023, 2022];
export const papers: Paper[] = [];
export const bank: ReviewedQuestion[] = [];
for (const year of years) {
  for (let session = 1; session <= 2; session++) {
    for (let shift = 1; shift <= 2; shift++) {
      const id = [year, session, shift].join("-");
      const n = year - 2020 + session + shift;
      const marking = {
        ...defaultMarking,
        numerical: {
          correct: 4,
          incorrect: year === 2022 ? 0 : -1,
          integer: shift === 1,
          tolerance: shift === 1 ? 0 : 0.01,
        },
      };
      const group: ReviewedQuestion[] = [
        {
          id: "1",
          subject: "Physics",
          chapter: "0-0",
          kind: "mcq",
          year,
          html:
            "<p>A body travels at a constant speed of " +
            n +
            " m/s. How far does it travel in 3 seconds?</p>",
          options: [n, 3 * n, 6 * n, 9 * n].map((x) => x + " m"),
          answer: "1",
          explanation:
            "For constant speed, distance equals speed multiplied by elapsed time.",
        },
        {
          id: "2",
          subject: "Physics",
          chapter: "0-1",
          kind: "numerical",
          year,
          html: "<p>The resistor shown carries a current of 2 A. Find the potential difference in volts.</p>",
          assets: [
            {
              url: "/assets/resistor.svg",
              type: "diagram",
              alt: "A single resistor labelled 5 ohms",
            },
          ],
          answer: "10",
          explanation: "Ohm’s law gives V = IR = 2 × 5 = 10 V.",
        },
        {
          id: "3",
          subject: "Physics",
          chapter: "0-2",
          kind: "numerical",
          year,
          html:
            "<p>A wave has a wavelength of 2 m and frequency " +
            n +
            " Hz. Find its speed in m/s.</p>",
          answer: String(2 * n),
        },
        {
          id: "4",
          subject: "Chemistry",
          chapter: "1-0",
          kind: "mcq",
          year,
          html: "<p>What is the molecular geometry of CO<sub>2</sub>?</p>",
          options: ["Bent", "Linear", "Trigonal planar", "Tetrahedral"],
          answer: "1",
          explanation:
            "Carbon has two bonding regions and no lone pairs, giving a linear arrangement.",
        },
        {
          id: "5",
          subject: "Chemistry",
          chapter: "1-1",
          kind: "mcq",
          year,
          html:
            "<p>Which species has " +
            n +
            " electrons?</p><table><thead><tr><th>Species</th><th>Atomic number</th></tr></thead><tbody><tr><td>M⁺</td><td>" +
            (n + 1) +
            "</td></tr><tr><td>X⁻</td><td>" +
            n +
            "</td></tr></tbody></table>",
          options: ["M⁺ only", "X⁻ only", "Both", "Neither"],
          answer: "0",
          explanation:
            "A singly positive ion has one electron fewer than its atomic number.",
        },
        {
          id: "6",
          subject: "Chemistry",
          chapter: "1-2",
          kind: "numerical",
          year,
          html:
            "<p>A solution contains " +
            n +
            " mol of solute in 0.5 L of solution. Find its molarity.</p>",
          answer: String(2 * n),
        },
        {
          id: "7",
          subject: "Mathematics",
          chapter: "2-0",
          kind: "numerical",
          year,
          html: "<p>Find the sum below.</p>",
          assets: [
            {
              url: "/assets/series.svg",
              type: "equation",
              alt: "Sum of k from 1 through 5",
            },
          ],
          answer: "15",
          explanation: "Add the first five positive integers to obtain 15.",
        },
        {
          id: "8",
          subject: "Mathematics",
          chapter: "2-1",
          kind: "numerical",
          year,
          html:
            "<p>Find the slope of the line joining (0, " +
            n +
            ") and (" +
            (shift === 2 ? "2" : "1") +
            ", 0).</p>",
          answer: String(-n / shift),
        },
        {
          id: "9",
          subject: "Mathematics",
          chapter: session === 1 ? "2-2" : undefined,
          kind: "mcq",
          year,
          html: "<p>Find the derivative of x<sup>3</sup> at x = " + n + ".</p>",
          options: [n * n, 3 * n, 3 * n * n, n ** 3].map(String),
          answer: "2",
          explanation: "The power rule gives 3x².",
        },
      ];
      const questions = (
        shift === 1 ? group : group.filter((q) => q.id !== "3")
      ).map((q) => ({ ...q, id: id + "-" + q.id }));
      bank.push(...questions);
      papers.push({
        id,
        date: year + (session === 1 ? "-01-24" : "-04-04"),
        session,
        shift,
        minutes: 180,
        questionIds: questions.map((q) => q.id),
        marking,
      });
    }
  }
}
