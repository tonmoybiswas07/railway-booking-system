import mongoose from "mongoose";
import { connectDb } from "../config/db";
import { env } from "../config/env";
import { StationModel } from "../models/station.model";
import { TrainModel } from "../models/train.model";
import { RouteModel } from "../models/route.model";
import { ScheduleModel } from "../models/schedule.model";
import { ServiceOccurrenceModel } from "../models/service-occurrence.model";
import { CoachModel } from "../models/coach.model";
import { SeatModel } from "../models/seat.model";

type StationSeed = { code: string; name: string; city: string };

export const BANGLADESH_STATIONS: StationSeed[] = [
  // Dhaka Division
  { code: "DA", name: "Dhaka Kamalapur", city: "Dhaka" },
  { code: "BMAN", name: "Dhaka Airport", city: "Dhaka" },
  { code: "CANT", name: "Dhaka Cantonment", city: "Dhaka" },
  { code: "TNGI", name: "Tongi Junction", city: "Gazipur" },
  { code: "JDP", name: "Joydebpur Junction", city: "Gazipur" },
  { code: "NRY", name: "Narayanganj", city: "Narayanganj" },
  { code: "NRS", name: "Narsingdi", city: "Narsingdi" },
  { code: "BBZ", name: "Bhairab Bazar Junction", city: "Kishoreganj" },
  { code: "KSHG", name: "Kishoreganj", city: "Kishoreganj" },
  { code: "TGL", name: "Tangail", city: "Tangail" },
  { code: "BBE", name: "Ibrahimabad (BB East)", city: "Tangail" },
  { code: "MNK", name: "Manikganj", city: "Manikganj" },
  { code: "MWA", name: "Mawa", city: "Munshiganj" },
  { code: "MNS", name: "Munshiganj", city: "Munshiganj" },
  { code: "BHG", name: "Bhanga Junction", city: "Faridpur" },
  { code: "FRD", name: "Faridpur", city: "Faridpur" },
  { code: "RJB", name: "Rajbari", city: "Rajbari" },
  { code: "GOP", name: "Gopalganj", city: "Gopalganj" },
  { code: "MDN", name: "Madaripur", city: "Madaripur" },
  { code: "SHP", name: "Shariatpur", city: "Shariatpur" },

  // Chattogram Division
  { code: "CGP", name: "Chattogram", city: "Chattogram" },
  { code: "DHZ", name: "Dohazari", city: "Chattogram" },
  { code: "CHK", name: "Chakaria", city: "Cox's Bazar" },
  { code: "CXB", name: "Cox's Bazar", city: "Cox's Bazar" },
  { code: "BBT", name: "Brahmanbaria", city: "Brahmanbaria" },
  { code: "AKH", name: "Akhaura Junction", city: "Brahmanbaria" },
  { code: "COM", name: "Cumilla", city: "Cumilla" },
  { code: "LKS", name: "Laksham Junction", city: "Cumilla" },
  { code: "FNI", name: "Feni Junction", city: "Feni" },
  { code: "NOA", name: "Noakhali (Maijdee)", city: "Noakhali" },
  { code: "CND", name: "Chandpur", city: "Chandpur" },
  { code: "LXM", name: "Lakshmipur", city: "Lakshmipur" },
  { code: "RNGM", name: "Rangamati", city: "Rangamati" },
  { code: "BDB", name: "Bandarban", city: "Bandarban" },
  { code: "KGR", name: "Khagrachhari", city: "Khagrachhari" },

  // Sylhet Division
  { code: "SYL", name: "Sylhet", city: "Sylhet" },
  { code: "SRM", name: "Srimangal", city: "Moulvibazar" },
  { code: "BNG", name: "Bhanugach (Moulvibazar)", city: "Moulvibazar" },
  { code: "KUL", name: "Kulaura Junction", city: "Moulvibazar" },
  { code: "SHG", name: "Shaistaganj", city: "Habiganj" },
  { code: "HBG", name: "Habiganj", city: "Habiganj" },
  { code: "SNM", name: "Sunamganj", city: "Sunamganj" },

  // Rajshahi Division
  { code: "RAJ", name: "Rajshahi", city: "Rajshahi" },
  { code: "ABD", name: "Abdulpur Junction", city: "Natore" },
  { code: "NTR", name: "Natore", city: "Natore" },
  { code: "ISW", name: "Ishwardi Junction", city: "Pabna" },
  { code: "PBN", name: "Pabna", city: "Pabna" },
  { code: "CTM", name: "Chatmohar", city: "Pabna" },
  { code: "JMT", name: "Jamtail", city: "Sirajganj" },
  { code: "ULP", name: "Ullapara", city: "Sirajganj" },
  { code: "SRJ", name: "Sirajganj Bazar", city: "Sirajganj" },
  { code: "BOG", name: "Bogura", city: "Bogura" },
  { code: "SNT", name: "Santahar Junction", city: "Bogura" },
  { code: "JPH", name: "Joypurhat", city: "Joypurhat" },
  { code: "NAO", name: "Naogaon", city: "Naogaon" },
  { code: "CHP", name: "Chapainawabganj", city: "Chapainawabganj" },

  // Khulna Division
  { code: "KLN", name: "Khulna", city: "Khulna" },
  { code: "NPA", name: "Noapara", city: "Jashore" },
  { code: "JSR", name: "Jashore Junction", city: "Jashore" },
  { code: "BNP", name: "Benapole", city: "Jashore" },
  { code: "NRL", name: "Narail", city: "Narail" },
  { code: "KSH", name: "Kashiani", city: "Gopalganj" },
  { code: "CHU", name: "Chuadanga", city: "Chuadanga" },
  { code: "DRN", name: "Darshana", city: "Chuadanga" },
  { code: "PRD", name: "Poradaha Junction", city: "Kushtia" },
  { code: "KST", name: "Kushtia Court", city: "Kushtia" },
  { code: "JHD", name: "Jhenaidah", city: "Jhenaidah" },
  { code: "MGD", name: "Magura", city: "Magura" },
  { code: "BGP", name: "Bagerhat", city: "Bagerhat" },
  { code: "STK", name: "Satkhira", city: "Satkhira" },
  { code: "MHR", name: "Meherpur", city: "Meherpur" },

  // Rangpur Division
  { code: "RNG", name: "Rangpur", city: "Rangpur" },
  { code: "PRB", name: "Parbatipur Junction", city: "Dinajpur" },
  { code: "DIN", name: "Dinajpur", city: "Dinajpur" },
  { code: "THK", name: "Thakurgaon Road", city: "Thakurgaon" },
  { code: "PNC", name: "Panchagarh", city: "Panchagarh" },
  { code: "LLH", name: "Lalmonirhat", city: "Lalmonirhat" },
  { code: "KRG", name: "Kurigram", city: "Kurigram" },
  { code: "SYD", name: "Saidpur", city: "Nilphamari" },
  { code: "NLP", name: "Nilphamari", city: "Nilphamari" },
  { code: "CHLM", name: "Chilahati", city: "Nilphamari" },
  { code: "GIB", name: "Gaibandha", city: "Gaibandha" },
  { code: "BNRP", name: "Bonarpara Junction", city: "Gaibandha" },

  // Mymensingh Division
  { code: "MYN", name: "Mymensingh Junction", city: "Mymensingh" },
  { code: "GFG", name: "Gafargaon", city: "Mymensingh" },
  { code: "JAM", name: "Jamalpur Town", city: "Jamalpur" },
  { code: "DWG", name: "Dewanganj Bazar", city: "Jamalpur" },
  { code: "NTRK", name: "Netrokona", city: "Netrokona" },
  { code: "SHRP", name: "Sherpur", city: "Sherpur" },

  // Barishal Division
  { code: "BRS", name: "Barishal", city: "Barishal" },
  { code: "PTK", name: "Patuakhali", city: "Patuakhali" },
  { code: "BHO", name: "Bhola", city: "Bhola" },
  { code: "JHK", name: "Jhalokathi", city: "Jhalokathi" },
  { code: "PRJ", name: "Pirojpur", city: "Pirojpur" },
  { code: "BRG", name: "Barguna", city: "Barguna" },
];

type RouteSeed = {
  code: string;
  name: string;
  stopCodes: string[];
  stepMinutes: number;
};

const ROUTE_SEEDS: RouteSeed[] = [
  {
    code: "BD-DHK-CXB",
    name: "Dhaka – Chattogram – Cox's Bazar Corridor",
    stopCodes: ["DA", "BMAN", "BBZ", "BBT", "AKH", "COM", "LKS", "FNI", "CGP", "DHZ", "CHK", "CXB"],
    stepMinutes: 45,
  },
  {
    code: "BD-CXB-DHK",
    name: "Cox's Bazar – Chattogram – Dhaka Corridor",
    stopCodes: ["CXB", "CHK", "DHZ", "CGP", "FNI", "LKS", "COM", "AKH", "BBT", "BBZ", "BMAN", "DA"],
    stepMinutes: 45,
  },
  {
    code: "BD-DHK-SYL",
    name: "Dhaka – Sylhet Intercity Corridor",
    stopCodes: ["DA", "BMAN", "NRS", "BBZ", "BBT", "SHG", "SRM", "BNG", "KUL", "SYL"],
    stepMinutes: 40,
  },
  {
    code: "BD-SYL-DHK",
    name: "Sylhet – Dhaka Intercity Corridor",
    stopCodes: ["SYL", "KUL", "BNG", "SRM", "SHG", "BBT", "BBZ", "NRS", "BMAN", "DA"],
    stepMinutes: 40,
  },
  {
    code: "BD-DHK-RAJ",
    name: "Dhaka – Rajshahi – Chapainawabganj Corridor",
    stopCodes: ["DA", "BMAN", "JDP", "TGL", "BBE", "JMT", "ULP", "CTM", "ISW", "ABD", "NTR", "RAJ", "CHP"],
    stepMinutes: 35,
  },
  {
    code: "BD-RAJ-DHK",
    name: "Chapainawabganj – Rajshahi – Dhaka Corridor",
    stopCodes: ["CHP", "RAJ", "NTR", "ABD", "ISW", "CTM", "ULP", "JMT", "BBE", "TGL", "JDP", "BMAN", "DA"],
    stepMinutes: 35,
  },
  {
    code: "BD-DHK-KLN",
    name: "Dhaka – Padma – Khulna Corridor",
    stopCodes: ["DA", "MWA", "BHG", "FRD", "RJB", "KSH", "GOP", "NRL", "JSR", "NPA", "KLN"],
    stepMinutes: 35,
  },
  {
    code: "BD-KLN-DHK",
    name: "Khulna – Padma – Dhaka Corridor",
    stopCodes: ["KLN", "NPA", "JSR", "NRL", "GOP", "KSH", "RJB", "FRD", "BHG", "MWA", "DA"],
    stepMinutes: 35,
  },
  {
    code: "BD-DHK-PNC",
    name: "Dhaka – Bogura – Dinajpur – Panchagarh Corridor",
    stopCodes: ["DA", "BMAN", "JDP", "TGL", "BBE", "BOG", "SNT", "NAO", "JPH", "PRB", "DIN", "THK", "PNC"],
    stepMinutes: 45,
  },
  {
    code: "BD-DHK-RNG",
    name: "Dhaka – Rangpur – Kurigram – Chilahati Corridor",
    stopCodes: ["DA", "BMAN", "JDP", "BBE", "BNRP", "GIB", "RNG", "LLH", "KRG", "SYD", "NLP", "CHLM"],
    stepMinutes: 45,
  },
  {
    code: "BD-DHK-MYN",
    name: "Dhaka – Mymensingh – Jamalpur – Netrokona Corridor",
    stopCodes: ["DA", "BMAN", "TNGI", "JDP", "GFG", "MYN", "NTRK", "JAM", "DWG"],
    stepMinutes: 35,
  },
  {
    code: "BD-CGP-SYL",
    name: "Chattogram – Cumilla – Sylhet Eastern Corridor",
    stopCodes: ["CGP", "FNI", "NOA", "LKS", "COM", "AKH", "SHG", "SRM", "KUL", "SYL"],
    stepMinutes: 45,
  },
  {
    code: "BD-KLN-RAJ",
    name: "Khulna – Kushtia – Rajshahi Western Corridor",
    stopCodes: ["KLN", "NPA", "JSR", "JHD", "CHU", "DRN", "PRD", "KST", "ISW", "ABD", "RAJ"],
    stepMinutes: 35,
  },
  {
    code: "BD-DHK-BRS",
    name: "Dhaka – Bhanga – Barishal – Patuakhali Southern Link",
    stopCodes: ["DA", "MNS", "MWA", "BHG", "MDN", "SHP", "BRS", "JHK", "PTK", "BRG"],
    stepMinutes: 40,
  },
  {
    code: "BD-DHK-SNM",
    name: "Dhaka – Habiganj – Sylhet – Sunamganj Express",
    stopCodes: ["NRY", "DA", "CANT", "BMAN", "NRS", "BBZ", "KSHG", "SHG", "HBG", "SYL", "SNM"],
    stepMinutes: 35,
  },
  {
    code: "BD-CND-CGP",
    name: "Chandpur – Lakshmipur – Noakhali – Chattogram – Hill Tracts",
    stopCodes: ["CND", "LKS", "LXM", "NOA", "FNI", "CGP", "RNGM", "BDB", "KGR"],
    stepMinutes: 40,
  },
  {
    code: "BD-SW-KLN",
    name: "Satkhira – Khulna – Bagerhat – Pirojpur – Barishal – Bhola",
    stopCodes: ["STK", "KLN", "BGP", "PRJ", "JHK", "BRS", "BHO"],
    stepMinutes: 45,
  },
  {
    code: "BD-WEST-LINK",
    name: "Benapole – Jashore – Magura – Meherpur – Pabna – Sirajganj",
    stopCodes: ["BNP", "JSR", "MGD", "JHD", "MHR", "CHU", "PRD", "KST", "ISW", "PBN", "SRJ"],
    stepMinutes: 35,
  },
  {
    code: "BD-DHK-SHRP",
    name: "Dhaka – Manikganj – Rajbari – Mymensingh – Sherpur Link",
    stopCodes: ["DA", "MNK", "RJB", "FRD", "BBE", "JDP", "MYN", "JAM", "SHRP"],
    stepMinutes: 40,
  },
];

type ScheduleSeed = {
  scheduleCode: string;
  trainNumber: string;
  trainName: string;
  routeCode: string;
  departureTime: string;
  arrivalTime: string;
};

const SCHEDULE_SEEDS: ScheduleSeed[] = [
  {
    scheduleCode: "SUBORNO-814",
    trainNumber: "814",
    trainName: "Cox's Bazar Express",
    routeCode: "BD-DHK-CXB",
    departureTime: "07:00",
    arrivalTime: "15:15",
  },
  {
    scheduleCode: "COXS-813",
    trainNumber: "813",
    trainName: "Cox's Bazar Return",
    routeCode: "BD-CXB-DHK",
    departureTime: "12:30",
    arrivalTime: "20:45",
  },
  {
    scheduleCode: "PARABAT-709",
    trainNumber: "709",
    trainName: "Parabat Express",
    routeCode: "BD-DHK-SYL",
    departureTime: "06:30",
    arrivalTime: "12:30",
  },
  {
    scheduleCode: "UPABAN-740",
    trainNumber: "740",
    trainName: "Upaban Express",
    routeCode: "BD-SYL-DHK",
    departureTime: "15:00",
    arrivalTime: "21:00",
  },
  {
    scheduleCode: "SILKCITY-753",
    trainNumber: "753",
    trainName: "Silkcity Express",
    routeCode: "BD-DHK-RAJ",
    departureTime: "08:00",
    arrivalTime: "15:00",
  },
  {
    scheduleCode: "PADMA-760",
    trainNumber: "760",
    trainName: "Padma Express",
    routeCode: "BD-RAJ-DHK",
    departureTime: "16:00",
    arrivalTime: "23:00",
  },
  {
    scheduleCode: "SUNDARBAN-726",
    trainNumber: "726",
    trainName: "Sundarban Express",
    routeCode: "BD-DHK-KLN",
    departureTime: "08:30",
    arrivalTime: "14:20",
  },
  {
    scheduleCode: "CHITRA-763",
    trainNumber: "763",
    trainName: "Chitra Express",
    routeCode: "BD-KLN-DHK",
    departureTime: "09:00",
    arrivalTime: "14:50",
  },
  {
    scheduleCode: "PANCHAGARH-793",
    trainNumber: "793",
    trainName: "Panchagarh Express",
    routeCode: "BD-DHK-PNC",
    departureTime: "09:15",
    arrivalTime: "18:15",
  },
  {
    scheduleCode: "RANGPUR-771",
    trainNumber: "771",
    trainName: "Rangpur Express",
    routeCode: "BD-DHK-RNG",
    departureTime: "09:45",
    arrivalTime: "18:00",
  },
  {
    scheduleCode: "TISTA-707",
    trainNumber: "707",
    trainName: "Tista Express",
    routeCode: "BD-DHK-MYN",
    departureTime: "07:30",
    arrivalTime: "12:10",
  },
  {
    scheduleCode: "PAHARIKA-719",
    trainNumber: "719",
    trainName: "Paharika Express",
    routeCode: "BD-CGP-SYL",
    departureTime: "09:00",
    arrivalTime: "15:45",
  },
  {
    scheduleCode: "KAPOTAKSHA-715",
    trainNumber: "715",
    trainName: "Kapotaksha Express",
    routeCode: "BD-KLN-RAJ",
    departureTime: "06:45",
    arrivalTime: "12:35",
  },
  {
    scheduleCode: "SOUTHERN-781",
    trainNumber: "781",
    trainName: "Southern Link Express",
    routeCode: "BD-DHK-BRS",
    departureTime: "10:00",
    arrivalTime: "16:00",
  },
  {
    scheduleCode: "HAOR-777",
    trainNumber: "777",
    trainName: "Haor & Kishoreganj Express",
    routeCode: "BD-DHK-SNM",
    departureTime: "11:00",
    arrivalTime: "16:50",
  },
  {
    scheduleCode: "MEGHNA-729",
    trainNumber: "729",
    trainName: "Meghna Hill Express",
    routeCode: "BD-CND-CGP",
    departureTime: "07:15",
    arrivalTime: "12:35",
  },
  {
    scheduleCode: "SUNDAR-745",
    trainNumber: "745",
    trainName: "Coastal Delta Express",
    routeCode: "BD-SW-KLN",
    departureTime: "08:15",
    arrivalTime: "12:45",
  },
  {
    scheduleCode: "BENAPOLE-795",
    trainNumber: "795",
    trainName: "Benapole Western Express",
    routeCode: "BD-WEST-LINK",
    departureTime: "07:45",
    arrivalTime: "13:35",
  },
  {
    scheduleCode: "BRAHMA-743",
    trainNumber: "743",
    trainName: "Brahmaputra Connector",
    routeCode: "BD-DHK-SHRP",
    departureTime: "13:15",
    arrivalTime: "18:35",
  },
];

const DEFAULT_COACH_TEMPLATE = [
  { coachCode: "KA", classCode: "AC", seatCount: 20 },
  { coachCode: "KHA", classCode: "SNIGDHA", seatCount: 24 },
  { coachCode: "GA", classCode: "S_CHAIR", seatCount: 32 },
];

function toDateTime(journeyDate: string, hhmm: string): Date {
  const [y, m, d] = journeyDate.split("-").map(Number);
  const [hh, mm] = hhmm.split(":").map(Number);
  return new Date(Date.UTC(y, m - 1, d, hh, mm, 0));
}

function buildRouteStops(stationIds: mongoose.Types.ObjectId[], stepMinutes: number) {
  return stationIds.map((stationId, idx) => {
    const isFirst = idx === 0;
    const isLast = idx === stationIds.length - 1;
    const arrival = idx * stepMinutes;
    const departure = arrival + 5;
    return {
      stationId,
      stopOrder: idx + 1,
      arrivalOffsetMinutes: isFirst ? null : arrival,
      departureOffsetMinutes: isLast ? null : isFirst ? 0 : departure,
      dayOffset: 0,
    };
  });
}

async function seedBangladesh() {
  await connectDb();
  console.log(`Connected to MongoDB (${env.MONGODB_DB_NAME})`);

  // 1. Upsert all Bangladesh destinations/stations
  const stationMap = new Map<string, mongoose.Types.ObjectId>();
  for (const s of BANGLADESH_STATIONS) {
    const doc = await StationModel.findOneAndUpdate(
      { code: s.code },
      { $set: { code: s.code, name: s.name, city: s.city, isActive: true } },
      { upsert: true, new: true },
    );
    stationMap.set(s.code, doc._id);
  }
  console.log(`Upserted ${stationMap.size} Bangladesh railway stations & district destinations.`);

  // 2. Upsert Routes
  const routeMap = new Map<string, mongoose.Types.ObjectId>();
  for (const r of ROUTE_SEEDS) {
    const stopIds = r.stopCodes.map((code) => {
      const id = stationMap.get(code);
      if (!id) throw new Error(`Missing station code ${code} in route ${r.code}`);
      return id;
    });
    const stops = buildRouteStops(stopIds, r.stepMinutes);
    const route = await RouteModel.findOneAndUpdate(
      { code: r.code },
      { $set: { code: r.code, name: r.name, stops, isActive: true } },
      { upsert: true, new: true },
    );
    routeMap.set(r.code, route._id);
  }
  console.log(`Upserted ${routeMap.size} Bangladesh intercity routes.`);

  // 3. Upsert Trains & Schedules + Generate Occurrences for next 7 days
  const today = new Date();
  const dates = Array.from({ length: 7 }).map((_, offset) => {
    const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + offset));
    return d.toISOString().slice(0, 10);
  });

  let createdOccurrences = 0;
  let createdSeats = 0;

  for (const item of SCHEDULE_SEEDS) {
    const train = await TrainModel.findOneAndUpdate(
      { trainNumber: item.trainNumber },
      { $set: { trainNumber: item.trainNumber, name: item.trainName, isActive: true } },
      { upsert: true, new: true },
    );
    const routeId = routeMap.get(item.routeCode);
    if (!routeId) throw new Error(`Missing route ${item.routeCode}`);

    const schedule = await ScheduleModel.findOneAndUpdate(
      { scheduleCode: item.scheduleCode },
      {
        $set: {
          trainId: train._id,
          routeId,
          scheduleCode: item.scheduleCode,
          departureTime: item.departureTime,
          arrivalTime: item.arrivalTime,
          operatingDays: [0, 1, 2, 3, 4, 5, 6],
          status: "active",
          coachTemplate: DEFAULT_COACH_TEMPLATE,
        },
      },
      { upsert: true, new: true },
    );

    for (const journeyDate of dates) {
      const existingOcc = await ServiceOccurrenceModel.findOne({
        scheduleId: schedule._id,
        journeyDate,
      });
      if (existingOcc) continue;

      const dep = toDateTime(journeyDate, item.departureTime);
      const arr = toDateTime(journeyDate, item.arrivalTime);
      const occ = await ServiceOccurrenceModel.create({
        scheduleId: schedule._id,
        trainId: train._id,
        routeId,
        journeyDate,
        status: "scheduled",
        departureAt: dep,
        arrivalAt: arr,
      });
      createdOccurrences += 1;

      for (const c of DEFAULT_COACH_TEMPLATE) {
        const coachDoc = await CoachModel.create({
          scheduleId: schedule._id,
          occurrenceId: occ._id,
          coachCode: c.coachCode,
          classCode: c.classCode,
          seatCount: c.seatCount,
          isActive: true,
        });
        const seats = Array.from({ length: c.seatCount }).map((_, idx) => {
          const seatNumber = String(idx + 1);
          return {
            occurrenceId: occ._id,
            coachId: coachDoc._id,
            coachCode: c.coachCode,
            seatNumber,
            classCode: c.classCode,
            seatKey: `${occ._id.toString()}:${c.coachCode}:${seatNumber}`,
            isActive: true,
          };
        });
        await SeatModel.insertMany(seats);
        createdSeats += seats.length;
      }
    }
  }

  console.log(
    `Upserted ${SCHEDULE_SEEDS.length} trains/schedules. Created ${createdOccurrences} new occurrences and ${createdSeats} seats (${dates[0]} to ${dates[dates.length - 1]}).`,
  );
  await mongoose.disconnect();
}

seedBangladesh().catch(async (err) => {
  console.error("Bangladesh seed failed:", err);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
