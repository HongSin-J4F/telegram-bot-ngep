require("dotenv").config();

const { Telegraf, Markup } = require("telegraf");

const { pool, startDatabase } = require("./database");

const bot = new Telegraf(process.env.BOT_TOKEN);

// =====================================
// TELEGRAM BOOKING CHANNEL
// =====================================

const BOOKING_CHAT_ID = "-1004340661445";

// =====================================
// EVENT SETTINGS
// =====================================

const EVENT_START = "2026-08-17";

const EVENT_END = "2026-09-24";

const TIMEZONE = "Asia/Phnom_Penh";

// =====================================
// USER SESSIONS
// =====================================

const userSession = {};

// =====================================
// TIME SLOTS
// =====================================

const timeSlots = {
  1: {
    start: "01:00 PM",
    end: "02:00 PM",
    display: "01:00 PM - 02:00 PM",
  },

  2: {
    start: "02:00 PM",
    end: "03:00 PM",
    display: "02:00 PM - 03:00 PM",
  },

  3: {
    start: "03:00 PM",
    end: "04:00 PM",
    display: "03:00 PM - 04:00 PM",
  },
};

// =====================================
// GET TODAY IN CAMBODIA
// =====================================

function getTodayCambodia() {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIMEZONE,

    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });

  return formatter.format(new Date());
}

// =====================================
// EVENT STATUS
// =====================================

function isBeforeEvent() {
  return getTodayCambodia() < EVENT_START;
}

function isEventEnded() {
  return getTodayCambodia() > EVENT_END;
}

// =====================================
// DELETE PREVIOUS MESSAGE
// =====================================

async function deletePreviousMessage(ctx) {
  const session = userSession[ctx.from.id];

  if (!session || !session.messageId) {
    return;
  }

  try {
    await ctx.telegram.deleteMessage(ctx.chat.id, session.messageId);
  } catch (error) {
    // Ignore if already deleted
  }

  session.messageId = null;
}

// =====================================
// SEND SCREEN
// =====================================

async function sendScreen(ctx, text, keyboard) {
  const session = userSession[ctx.from.id];

  await deletePreviousMessage(ctx);

  const message = await ctx.reply(text, Markup.inlineKeyboard(keyboard));

  if (session) {
    session.messageId = message.message_id;
  }

  return message;
}

// =====================================
// CREATE TEAM BUTTONS
// 4 × 4
// =====================================

async function createTeamButtons() {
  const result = await pool.query(
    `
            SELECT *
            FROM teams
            ORDER BY id
            `,
  );

  const teams = result.rows;

  const buttons = [];

  for (let i = 0; i < teams.length; i += 4) {
    const row = [];

    for (let j = 0; j < 4; j++) {
      if (teams[i + j]) {
        row.push(
          Markup.button.callback(
            teams[i + j].name,

            `team_${teams[i + j].id}`,
          ),
        );
      }
    }

    buttons.push(row);
  }

  return buttons;
}

// =====================================
// GET ALL EVENT DATES
// MONDAY - THURSDAY
// =====================================

function getEventDates() {
  const dates = [];

  const current = new Date(EVENT_START + "T00:00:00");

  const end = new Date(EVENT_END + "T00:00:00");

  while (current <= end) {
    const day = current.getDay();

    // Monday = 1
    // Tuesday = 2
    // Wednesday = 3
    // Thursday = 4

    if (day >= 1 && day <= 4) {
      const year = current.getFullYear();

      const month = String(current.getMonth() + 1).padStart(2, "0");

      const date = String(current.getDate()).padStart(2, "0");

      const value = `${year}-${month}-${date}`;

      const display = current.toLocaleDateString("en-US", {
        weekday: "short",
        day: "numeric",
        month: "short",
        year: "numeric",
      });

      dates.push({
        value,
        display,
      });
    }

    current.setDate(current.getDate() + 1);
  }

  return dates;
}

// =====================================
// FUTURE EVENT DATES
// =====================================

function getFutureEventDates() {
  const today = getTodayCambodia();

  return getEventDates().filter((date) => date.value >= today);
}

// =====================================
// GET WEEK INDEX
// =====================================

function getWeekIndexForDate(date) {
  const allDates = getEventDates();

  const index = allDates.findIndex((item) => item.value === date);

  if (index === -1) {
    return 0;
  }

  return Math.floor(index / 4);
}

// =====================================
// CURRENT WEEK
// =====================================

function getCurrentWeekIndex() {
  const futureDates = getFutureEventDates();

  if (futureDates.length === 0) {
    return -1;
  }

  return getWeekIndexForDate(futureDates[0].value);
}

// =====================================
// GET WEEK DATES
// =====================================

function getWeekDates(weekIndex) {
  const allDates = getEventDates();

  const startIndex = weekIndex * 4;

  const dates = allDates.slice(startIndex, startIndex + 4);

  const today = getTodayCambodia();

  return dates.filter((date) => date.value >= today);
}

// =====================================
// SHOW DATE SCREEN
// =====================================

async function showDateScreen(ctx) {
  const session = userSession[ctx.from.id];

  if (!session) {
    return;
  }

  // =================================
  // EVENT ENDED
  // =================================

  if (isEventEnded()) {
    await deletePreviousMessage(ctx);

    await ctx.reply(
      "⛔ The room booking event has ended.\n\n" +
        "📅 Event period: 17 Aug 2026 - 24 Sep 2026",
    );

    delete userSession[ctx.from.id];

    return;
  }

  // =================================
  // SET WEEK
  // =================================

  if (session.weekIndex === undefined) {
    session.weekIndex = isBeforeEvent() ? 0 : getCurrentWeekIndex();
  }

  let dates = getWeekDates(session.weekIndex);

  // =================================
  // MOVE TO NEXT WEEK
  // =================================

  while (dates.length === 0) {
    const totalWeeks = Math.ceil(getEventDates().length / 4);

    if (session.weekIndex >= totalWeeks - 1) {
      await deletePreviousMessage(ctx);

      await ctx.reply(
        "⛔ There are no more available booking dates.\n\n" +
          "📅 Event ends: 24 Sep 2026",
      );

      delete userSession[ctx.from.id];

      return;
    }

    session.weekIndex++;

    dates = getWeekDates(session.weekIndex);
  }

  // =================================
  // WEEK DISPLAY
  // =================================

  const firstDate = dates[0];

  const lastDate = dates[dates.length - 1];

  const firstDisplay = new Date(
    firstDate.value + "T00:00:00",
  ).toLocaleDateString("en-US", {
    day: "numeric",
    month: "short",
  });

  const lastDisplay = new Date(lastDate.value + "T00:00:00").toLocaleDateString(
    "en-US",
    {
      day: "numeric",
      month: "short",
    },
  );

  // =================================
  // DATE BUTTONS
  // =================================

  const buttons = [];

  for (let i = 0; i < dates.length; i += 2) {
    const row = [];

    row.push(
      Markup.button.callback(dates[i].display, `date_${dates[i].value}`),
    );

    if (dates[i + 1]) {
      row.push(
        Markup.button.callback(
          dates[i + 1].display,
          `date_${dates[i + 1].value}`,
        ),
      );
    }

    buttons.push(row);
  }

  // =================================
  // WEEK NAVIGATION
  // =================================

  const navigation = [];

  if (session.weekIndex > 0) {
    navigation.push(
      Markup.button.callback("⬅️ Previous Week", "previous_week"),
    );
  }

  const totalWeeks = Math.ceil(getEventDates().length / 4);

  if (session.weekIndex < totalWeeks - 1) {
    navigation.push(Markup.button.callback("➡️ Next Week", "next_week"));
  }

  if (navigation.length > 0) {
    buttons.push(navigation);
  }

  // =================================
  // BACK
  // =================================

  buttons.push([Markup.button.callback("⬅️ Back", "back_team")]);

  await sendScreen(
    ctx,

    `📅 Select a date\n\n` + `Week: ${firstDisplay} - ${lastDisplay}`,

    buttons,
  );
}

// =====================================
// GET ROOM STATUS
// =====================================

async function getRoomStatus(roomId, date) {
  const result = await pool.query(
    `
            SELECT start_time
            FROM bookings

            WHERE room_id = $1
            AND date = $2
            `,

    [roomId, date],
  );

  const bookedTimes = new Set(result.rows.map((booking) => booking.start_time));

  const allSlotsBooked = Object.values(timeSlots).every((slot) =>
    bookedTimes.has(slot.start),
  );

  return {
    bookedTimes,
    allSlotsBooked,
  };
}

// =====================================
// SHOW ROOM SCREEN
// =====================================

async function showRoomScreen(ctx) {
  const session = userSession[ctx.from.id];

  if (!session) {
    return;
  }

  const validDate = getFutureEventDates().some(
    (date) => date.value === session.date,
  );

  if (!validDate) {
    await ctx.answerCbQuery("❌ This date is no longer available.", {
      show_alert: true,
    });

    await showDateScreen(ctx);

    return;
  }

  const result = await pool.query(
    `
            SELECT *
            FROM rooms
            ORDER BY id
            `,
  );

  const rooms = result.rows;

  const buttons = [];

  for (const room of rooms) {
    const status = await getRoomStatus(room.id, session.date);

    if (status.allSlotsBooked) {
      buttons.push([
        Markup.button.callback(`🔴 ${room.name} - Booked`, `room_${room.id}`),
      ]);
    } else {
      buttons.push([
        Markup.button.callback(
          `🟢 ${room.name} - Available`,
          `room_${room.id}`,
        ),
      ]);
    }
  }

  buttons.push([Markup.button.callback("⬅️ Back", "back_date")]);

  await sendScreen(
    ctx,

    `📅 Date: ${session.date}\n\n` + `🏠 Select a room:`,

    buttons,
  );
}

// =====================================
// SHOW TIME SCREEN
// =====================================

async function showTimeScreen(ctx) {
  const session = userSession[ctx.from.id];

  if (!session) {
    return;
  }

  const roomResult = await pool.query(
    `
            SELECT *
            FROM rooms
            WHERE id = $1
            `,
    [session.roomId],
  );

  const room = roomResult.rows[0];

  if (!room) {
    return;
  }

  const validDate = getFutureEventDates().some(
    (date) => date.value === session.date,
  );

  if (!validDate) {
    await ctx.answerCbQuery("❌ This date is no longer available.", {
      show_alert: true,
    });

    await showDateScreen(ctx);

    return;
  }

  const status = await getRoomStatus(room.id, session.date);

  const buttons = [];

  for (const [slotNumber, slot] of Object.entries(timeSlots)) {
    const isBooked = status.bookedTimes.has(slot.start);

    if (isBooked) {
      buttons.push([
        Markup.button.callback(
          `🔴 Slot ${slotNumber} - ${slot.display} - Booked`,
          `booked_${slotNumber}`,
        ),
      ]);
    } else {
      buttons.push([
        Markup.button.callback(
          `🟢 Slot ${slotNumber} - ${slot.display} - Available`,
          `time_${slotNumber}`,
        ),
      ]);
    }
  }

  buttons.push([Markup.button.callback("⬅️ Back", "back_room")]);

  await sendScreen(
    ctx,

    `🏠 ${room.name}\n` + `📅 ${session.date}\n\n` + `⏰ Select a time slot:`,

    buttons,
  );
}

// =====================================
// START
// =====================================

bot.start(async (ctx) => {
  if (isEventEnded()) {
    await ctx.reply(
      "⛔ The room booking event has ended.\n\n" +
        "📅 Event period: 17 Aug 2026 - 24 Sep 2026",
    );

    return;
  }

  const teams = await createTeamButtons();

  userSession[ctx.from.id] = {
    weekIndex: isBeforeEvent() ? 0 : getCurrentWeekIndex(),
  };

  const message = await ctx.reply(
    "🏠 Room Booking System\n\n" + "Select your team:",

    Markup.inlineKeyboard(teams),
  );

  userSession[ctx.from.id].messageId = message.message_id;
});

// =====================================
// TEAM SELECT
// =====================================

bot.action(/team_(\d+)/, async (ctx) => {
  await ctx.answerCbQuery();

  const teamId = ctx.match[1];

  const result = await pool.query(
    `
                SELECT *
                FROM teams
                WHERE id = $1
                `,
    [teamId],
  );

  const team = result.rows[0];

  if (!team) {
    await ctx.reply("❌ Team not found.");

    return;
  }

  const session = userSession[ctx.from.id] || {};

  session.teamId = teamId;

  session.weekIndex = isBeforeEvent() ? 0 : getCurrentWeekIndex();

  userSession[ctx.from.id] = session;

  await showDateScreen(ctx);
});

// =====================================
// NEXT WEEK
// =====================================

bot.action("next_week", async (ctx) => {
  await ctx.answerCbQuery();

  const session = userSession[ctx.from.id];

  if (!session) {
    return;
  }

  const totalWeeks = Math.ceil(getEventDates().length / 4);

  if (session.weekIndex < totalWeeks - 1) {
    session.weekIndex++;
  }

  await showDateScreen(ctx);
});

// =====================================
// PREVIOUS WEEK
// =====================================

bot.action("previous_week", async (ctx) => {
  await ctx.answerCbQuery();

  const session = userSession[ctx.from.id];

  if (!session) {
    return;
  }

  if (session.weekIndex > 0) {
    session.weekIndex--;
  }

  await showDateScreen(ctx);
});

// =====================================
// DATE SELECT
// =====================================

bot.action(/date_(.+)/, async (ctx) => {
  await ctx.answerCbQuery();

  const date = ctx.match[1];

  const session = userSession[ctx.from.id];

  if (!session) {
    await ctx.reply("❌ Session expired. Please use /start again.");

    return;
  }

  // FINAL DATE VALIDATION

  const validDate = getFutureEventDates().some((item) => item.value === date);

  if (!validDate) {
    await ctx.answerCbQuery("❌ This date has already passed.", {
      show_alert: true,
    });

    await showDateScreen(ctx);

    return;
  }

  session.date = date;

  await showRoomScreen(ctx);
});

// =====================================
// ROOM SELECT
// =====================================

bot.action(/room_(\d+)/, async (ctx) => {
  await ctx.answerCbQuery();

  const roomId = ctx.match[1];

  const session = userSession[ctx.from.id];

  if (!session) {
    await ctx.reply("❌ Session expired. Please use /start again.");

    return;
  }

  const result = await pool.query(
    `
                SELECT *
                FROM rooms
                WHERE id = $1
                `,
    [roomId],
  );

  const room = result.rows[0];

  if (!room) {
    await ctx.reply("❌ Room not found.");

    return;
  }

  const status = await getRoomStatus(roomId, session.date);

  if (status.allSlotsBooked) {
    await ctx.answerCbQuery("❌ All time slots for this room are booked.", {
      show_alert: true,
    });

    await showRoomScreen(ctx);

    return;
  }

  session.roomId = roomId;

  await showTimeScreen(ctx);
});

// =====================================
// BOOKED SLOT
// =====================================

bot.action(/booked_(\d+)/, async (ctx) => {
  await ctx.answerCbQuery("❌ This time slot is already booked.", {
    show_alert: true,
  });
});

// =====================================
// TIME SELECT
// =====================================

bot.action(/time_(\d+)/, async (ctx) => {
  await ctx.answerCbQuery();

  const slotNumber = ctx.match[1];

  const selectedTime = timeSlots[slotNumber];

  if (!selectedTime) {
    await ctx.reply("❌ Invalid time slot.");

    return;
  }

  const session = userSession[ctx.from.id];

  if (!session) {
    await ctx.reply("❌ Session expired. Please use /start again.");

    return;
  }

  // =================================
  // CHECK DATE
  // =================================

  const validDate = getFutureEventDates().some(
    (date) => date.value === session.date,
  );

  if (!validDate) {
    await ctx.answerCbQuery("❌ This date is no longer available.", {
      show_alert: true,
    });

    await showDateScreen(ctx);

    return;
  }

  // =================================
  // CHECK ROOM
  // =================================

  const roomResult = await pool.query(
    `
                SELECT *
                FROM rooms
                WHERE id = $1
                `,
    [session.roomId],
  );

  const room = roomResult.rows[0];

  if (!room) {
    await ctx.reply("❌ Room not found.");

    return;
  }

  // =================================
  // CHECK SLOT
  // =================================

  const bookingResult = await pool.query(
    `
                SELECT id
                FROM bookings

                WHERE room_id = $1
                AND date = $2
                AND start_time = $3
                `,

    [session.roomId, session.date, selectedTime.start],
  );

  if (bookingResult.rows.length > 0) {
    await ctx.answerCbQuery("❌ This time slot was just booked.", {
      show_alert: true,
    });

    await showTimeScreen(ctx);

    return;
  }

  session.startTime = selectedTime.start;

  session.endTime = selectedTime.end;

  session.time = selectedTime.display;

  // =================================
  // GET TEAM
  // =================================

  const teamResult = await pool.query(
    `
                SELECT *
                FROM teams
                WHERE id = $1
                `,
    [session.teamId],
  );

  const team = teamResult.rows[0];

  // =================================
  // CONFIRMATION
  // =================================

  await sendScreen(
    ctx,

    `📋 Booking Summary\n\n` +
      `👥 Team: ${team.name}\n` +
      `📅 Date: ${session.date}\n` +
      `⏰ Time: ${session.time}\n` +
      `🏠 Room: ${room.name}\n\n` +
      `Confirm booking?`,

    [
      [
        Markup.button.callback("✅ Confirm", `confirm_${room.id}`),

        Markup.button.callback("❌ Cancel", "cancel_booking"),
      ],

      [Markup.button.callback("⬅️ Back", "back_time")],
    ],
  );
});

// =====================================
// CONFIRM BOOKING
// =====================================

bot.action(/confirm_(\d+)/, async (ctx) => {
  await ctx.answerCbQuery();

  const roomId = ctx.match[1];

  const session = userSession[ctx.from.id];

  if (!session) {
    await ctx.reply("❌ Session expired. Please use /start again.");

    return;
  }

  // =================================
  // FINAL DATE CHECK
  // =================================

  const validDate = getFutureEventDates().some(
    (date) => date.value === session.date,
  );

  if (!validDate) {
    delete userSession[ctx.from.id];

    await ctx.reply("❌ Sorry, this booking date is no longer available.");

    return;
  }

  // =================================
  // GET TEAM
  // =================================

  const teamResult = await pool.query(
    `
                SELECT *
                FROM teams
                WHERE id = $1
                `,
    [session.teamId],
  );

  const team = teamResult.rows[0];

  // =================================
  // GET ROOM
  // =================================

  const roomResult = await pool.query(
    `
                SELECT *
                FROM rooms
                WHERE id = $1
                `,
    [roomId],
  );

  const room = roomResult.rows[0];

  if (!team || !room) {
    await ctx.reply("❌ Invalid team or room.");

    return;
  }

  // =================================
  // INSERT BOOKING
  //
  // PostgreSQL UNIQUE constraint
  // protects against two users
  // booking simultaneously.
  // =================================

  try {
    await pool.query(
      `
                INSERT INTO bookings
                (
                    team_id,
                    room_id,
                    date,
                    start_time,
                    end_time,
                    user_id
                )

                VALUES
                (
                    $1,
                    $2,
                    $3,
                    $4,
                    $5,
                    $6
                )
                `,

      [
        session.teamId,
        roomId,
        session.date,
        session.startTime,
        session.endTime,
        String(ctx.from.id),
      ],
    );
  } catch (error) {
    // =================================
    // DUPLICATE BOOKING
    // =================================

    if (error.code === "23505") {
      delete userSession[ctx.from.id];

      await ctx.reply(
        `❌ Sorry, ${room.name} was just booked by another team.`,
      );

      return;
    }

    console.error("Booking error:", error.message);

    await ctx.reply("❌ Something went wrong while booking. Please try again.");

    return;
  }

  // =================================
  // DELETE OLD MESSAGE
  // =================================

  await deletePreviousMessage(ctx);

  // =================================
  // SUCCESS MESSAGE
  // =================================

  const userMessage = `✅ BOOKING SUCCESSFUL!

👥 Team: ${team.name}
🏠 Room: ${room.name}
📅 Date: ${session.date}
⏰ Time: ${session.time}

Your room has been successfully booked.`;

  await ctx.reply(userMessage);

  // =================================
  // USERNAME
  // =================================

  const username = ctx.from.username
    ? `@${ctx.from.username}`
    : ctx.from.first_name || "Unknown";

  // =================================
  // CHANNEL MESSAGE
  // =================================

  const channelMessage = `📢 NEW ROOM BOOKING

👥 Team: ${team.name}
🏠 Room: ${room.name}
📅 Date: ${session.date}
⏰ Time: ${session.time}

👤 Booked by: ${username}`;

  try {
    await bot.telegram.sendMessage(BOOKING_CHAT_ID, channelMessage);
  } catch (error) {
    console.error("Failed to send booking to channel:", error.message);
  }

  delete userSession[ctx.from.id];
});

// =====================================
// BACK → TEAM
// =====================================

bot.action("back_team", async (ctx) => {
  await ctx.answerCbQuery();

  const session = userSession[ctx.from.id] || {};

  session.weekIndex = isBeforeEvent() ? 0 : getCurrentWeekIndex();

  userSession[ctx.from.id] = session;

  const teams = await createTeamButtons();

  await sendScreen(
    ctx,

    "🏠 Room Booking System\n\n" + "Select your team:",

    teams,
  );
});

// =====================================
// BACK → DATE
// =====================================

bot.action("back_date", async (ctx) => {
  await ctx.answerCbQuery();

  const session = userSession[ctx.from.id];

  if (!session) {
    return;
  }

  delete session.date;
  delete session.roomId;

  await showDateScreen(ctx);
});

// =====================================
// BACK → ROOM
// =====================================

bot.action("back_room", async (ctx) => {
  await ctx.answerCbQuery();

  const session = userSession[ctx.from.id];

  if (!session) {
    return;
  }

  delete session.roomId;

  await showRoomScreen(ctx);
});

// =====================================
// BACK → TIME
// =====================================

bot.action("back_time", async (ctx) => {
  await ctx.answerCbQuery();

  const session = userSession[ctx.from.id];

  if (!session) {
    return;
  }

  delete session.startTime;
  delete session.endTime;
  delete session.time;

  await showTimeScreen(ctx);
});

// =====================================
// CANCEL
// =====================================

bot.action("cancel_booking", async (ctx) => {
  await ctx.answerCbQuery();

  delete userSession[ctx.from.id];

  try {
    await ctx.telegram.deleteMessage(
      ctx.chat.id,

      ctx.callbackQuery.message.message_id,
    );
  } catch (error) {
    // Ignore
  }

  await ctx.reply(
    "❌ Booking cancelled.\n\n" + "Use /start to make a new booking.",
  );
});

// =====================================
// START EVERYTHING
// =====================================

async function startBot() {
  try {
    await startDatabase();

    await bot.launch();

    console.log("Telegram bot is running.");
  } catch (error) {
    console.error("Failed to start:", error.message);

    process.exit(1);
  }
}

startBot();

// =====================================
// GRACEFUL SHUTDOWN
// =====================================

process.once("SIGINT", () => {
  bot.stop("SIGINT");

  pool.end();
});

process.once("SIGTERM", () => {
  bot.stop("SIGTERM");

  pool.end();
});
