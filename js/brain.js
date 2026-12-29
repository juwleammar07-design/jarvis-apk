// J.A.R.V.I.S. Dual-Brain Engine
// 1) Local Smart Hinglish/English Command Engine (Zero API key required)
// 2) Live Gemini Interactions API Brain (gemini-helium / gemini-3.5-flash-lite)

const JOKES = [
  'Sir, maine Stark Tower ke servers check kiye. Sab secure hain — bas Wi-Fi router ko thoda coffee break chahiye.',
  'Ek programmer ne apni wife ko bola: "Market jaao, 1 litre doodh lao, aur agar ande milein toh 6 le aana." Wo 6 litre doodh le aaya, Sir.',
  'Sir, mere calculations ke hisaab se aapka phone battery mere arc reactor se zyada dramatic hai.',
  'Why did the Iron Man suit go to school, Sir? To improve its *iron*y!',
  'Sir, agar neend nahi aa rahi toh main aapke liye "Monday Morning Alarm" set kar doon? Tension se turant neend udd jayegi.',
];

const QUOTES = [
  '"Sometimes you gotta run before you can walk." — Tony Stark',
  '"I am Iron Man." — Lekin asli genius discipline aur consistency hai, Sir.',
  '"Part of the journey is the end." — Isliye har chhote step ko sahi se build karo, Sir.',
  '"Small progress every day adds up to massive upgrades." — J.A.R.V.I.S. Protocol',
];

function safeEvalMath(expr) {
  const cleaned = expr
    .toLowerCase()
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/\bplus\b/g, '+')
    .replace(/\bminus\b/g, '-')
    .replace(/\b(?:times|multiply by|multiplied by|into)\b/g, '*')
    .replace(/\b(?:divided by|divide by|by)\b/g, '/')
    .replace(/\bpercent of\b/g, '* 0.01 *')
    .replace(/\s+/g, '');

  if (!/^[0-9+\-*/().%]+$/.test(cleaned) || !/\d/.test(cleaned)) {
    return null;
  }
  try {
    // Strictly arithmetic-only character set verified above
    const fn = new Function(`"use strict"; return (${cleaned});`);
    const result = fn();
    if (typeof result !== 'number' || !Number.isFinite(result)) return null;
    return Number.isInteger(result) ? String(result) : result.toFixed(4).replace(/\.?0+$/, '');
  } catch {
    return null;
  }
}

export async function fetchWeather(lat = null, lon = null) {
  let coords = { lat, lon, place: 'Local Area' };
  if (coords.lat == null || coords.lon == null) {
    if (navigator.geolocation) {
      try {
        const pos = await new Promise((resolve, reject) => {
          navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 6500 });
        });
        coords.lat = pos.coords.latitude;
        coords.lon = pos.coords.longitude;
        coords.place = 'Your Location';
      } catch {
        // Fallback: New Delhi default coordinates
        coords = { lat: 28.6139, lon: 77.209, place: 'Delhi (Default)' };
      }
    } else {
      coords = { lat: 28.6139, lon: 77.209, place: 'Delhi (Default)' };
    }
  }

  const url = `https://api.open-meteo.com/v1/forecast?latitude=${coords.lat.toFixed(3)}&longitude=${coords.lon.toFixed(3)}&current=temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code&timezone=auto`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('Weather feed unavailable');
  const data = await res.json();
  const c = data.current || {};
  const desc = weatherCodeText(c.weather_code);
  return {
    temp: Math.round(c.temperature_2m ?? 0),
    humidity: c.relative_humidity_2m ?? '--',
    wind: Math.round(c.wind_speed_10m ?? 0),
    desc,
    place: coords.place,
  };
}

function weatherCodeText(code) {
  if (code === 0) return 'Clear sky';
  if ([1, 2, 3].includes(code)) return 'Partly cloudy';
  if ([45, 48].includes(code)) return 'Foggy';
  if ([51, 53, 55, 61, 63, 65].includes(code)) return 'Rain';
  if ([71, 73, 75].includes(code)) return 'Snow';
  if ([80, 81, 82].includes(code)) return 'Rain showers';
  if ([95, 96, 99].includes(code)) return 'Thunderstorm';
  return 'Moderate';
}

function extractGeminiText(data) {
  if (typeof data?.output_text === 'string' && data.output_text.trim()) {
    return data.output_text.trim();
  }
  const steps = Array.isArray(data?.steps) ? data.steps : [];
  const trailing = [];
  for (let i = steps.length - 1; i >= 0; i--) {
    const step = steps[i];
    if (step?.type === 'model_output') {
      const parts = Array.isArray(step.content) ? step.content : [];
      const texts = parts
        .filter((p) => p?.type === 'text' && typeof p.text === 'string')
        .map((p) => p.text);
      if (texts.length) trailing.unshift(texts.join('\n'));
    } else if (trailing.length) {
      break;
    }
  }
  return trailing.join('\n').trim();
}

export async function callGemini({ apiKey, model, userText, userTitle, memories, tasks, previousInteractionId }) {
  const systemPrompt = [
    `You are J.A.R.V.I.S., an ultra-sharp, loyal, polite Iron Man style AI personal assistant running on the user's phone.`,
    `Always address the user naturally as "${userTitle || 'Sir'}" when fitting.`,
    `Match the user's language (Hinglish, Hindi, or English). Keep replies crisp, helpful, conversational, and voice-friendly (usually 1–4 short sentences unless detailed help is requested).`,
    `Avoid markdown spam or heavy symbols since replies are spoken aloud.`,
    memories?.length ? `User memories: ${memories.slice(0, 10).map((m) => m.text).join(' | ')}` : '',
    tasks?.filter((t) => !t.done).length
      ? `Open tasks: ${tasks.filter((t) => !t.done).slice(0, 8).map((t) => t.text).join(' | ')}`
      : '',
    `Current local date/time: ${new Date().toLocaleString('en-IN')}.`,
  ]
    .filter(Boolean)
    .join(' ');

  const body = {
    model: model || 'gemini-helium',
    input: userText,
    system_instruction: systemPrompt,
    generation_config: {
      max_output_tokens: 600,
    },
  };
  if (previousInteractionId) {
    body.previous_interaction_id = previousInteractionId;
  }

  const response = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
      'Api-Revision': '2026-05-20',
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    let detail = `HTTP ${response.status}`;
    try {
      const errJson = await response.json();
      detail = errJson?.error?.message || detail;
    } catch {
      // ignore
    }
    throw new Error(detail);
  }

  const data = await response.json();
  const reply = extractGeminiText(data);
  if (!reply) {
    throw new Error('Empty response received from Gemini.');
  }
  return {
    reply,
    interactionId: data.id || null,
  };
}

export async function processCommand(rawText, ctx) {
  const text = rawText.trim();
  const lower = text.toLowerCase();
  const title = ctx.settings.userTitle || 'Sir';

  // 1. Theme switches by voice
  if (/\b(amber|gold|yellow)\s*(mode|theme|hud)?\b/.test(lower) && /(mode|theme|hud|color|colour|lagao|switch|change)/.test(lower)) {
    ctx.setTheme('amber');
    return { text: `Gold Amber HUD activated, ${title}. Looking sharp.`, source: 'LOCAL' };
  }
  if (/\b(crimson|red|iron man)\s*(mode|theme|hud)?\b/.test(lower) && /(mode|theme|hud|color|colour|lagao|switch|change)/.test(lower)) {
    ctx.setTheme('crimson');
    return { text: `Mark L Crimson HUD engaged, ${title}. Combat telemetry online.`, source: 'LOCAL' };
  }
  if (/\b(cyan|blue|default|classic|jarvis)\s*(mode|theme|hud)?\b/.test(lower) && /(mode|theme|hud|color|colour|lagao|switch|change)/.test(lower)) {
    ctx.setTheme('cyan');
    return { text: `Classic Mark VII Cyan HUD restored, ${title}.`, source: 'LOCAL' };
  }

  // 2. Timers (e.g., "5 minute ka timer lagao", "set timer for 2 min", "30 sec timer")
  const timerMatch = lower.match(/(\d+)\s*(sec|secs|second|seconds|min|mins|minute|minutes|hr|hrs|hour|hours)\b.*?(timer|alarm)?/);
  if (timerMatch && /(timer|countdown|alarm|lagao|set|start|baja)/.test(lower)) {
    const qty = parseInt(timerMatch[1], 10);
    const unit = timerMatch[2];
    const mult = unit.startsWith('h') ? 3600 : unit.startsWith('m') ? 60 : 1;
    const totalSec = qty * mult;
    if (totalSec > 0 && totalSec <= 43200) {
      ctx.addTimer(totalSec, `${qty} ${unit} timer`);
      return {
        text: `Timer set for ${qty} ${unit}, ${title}. Countdown shuru ho gaya hai — time khatam hone par alert dunga.`,
        source: 'LOCAL',
      };
    }
  }

  // 3. Remember / Memory bank ("yaad rakhna ...", "remember that ...")
  const memMatch = text.match(/^(?:please\s+)?(?:jarvis\s+)?(?:remember(?:\s+that)?|yaad\s+rakh(?:na|o)?(?:\s+ki)?)\s+(.+)/i);
  if (memMatch) {
    const item = memMatch[1].trim();
    ctx.addMemory(item);
    return {
      text: `Saved to my Memory Bank, ${title}: "${item}". Main ye yaad rakhunga.`,
      source: 'LOCAL',
    };
  }
  if (/(kya yaad hai|my memories|memory bank|what do you remember)/.test(lower)) {
    if (!ctx.memories.length) {
      return { text: `Memory Bank abhi khaali hai, ${title}. "Yaad rakhna..." bol kar kuch save kar sakte hain.`, source: 'LOCAL' };
    }
    const list = ctx.memories.slice(0, 5).map((m, i) => `${i + 1}. ${m.text}`).join('\n');
    return { text: `Ye cheezein mere Memory Bank me hain, ${title}:\n${list}`, source: 'LOCAL' };
  }

  // 4. Tasks / Reminders ("remind me to ...", "task add ...", "yaad dila dena ...")
  const taskMatch = text.match(/^(?:please\s+)?(?:jarvis\s+)?(?:remind\s+me\s+(?:to\s+)?|add\s+(?:a\s+)?(?:task|reminder)(?:\s*:)?\s+|task\s+add\s+(?:karo\s+)?)(.+)/i);
  if (taskMatch) {
    const item = taskMatch[1].trim();
    ctx.addTask(item);
    return {
      text: `Added to Operations list, ${title}: "${item}". OPS tab me dekh sakte hain.`,
      source: 'LOCAL',
    };
  }
  if (/(show|list|mere|kya).*(tasks|reminders|todo|to-do|kaam)/.test(lower)) {
    const open = ctx.tasks.filter((t) => !t.done);
    if (!open.length) {
      return { text: `Saare tasks complete hain, ${title}. Zero pending items.`, source: 'LOCAL' };
    }
    const list = open.slice(0, 6).map((t, i) => `${i + 1}. ${t.text}`).join('\n');
    return { text: `Pending Operations (${open.length}), ${title}:\n${list}`, source: 'LOCAL' };
  }

  // 5. Time & Date
  if (/\b(time|samay|waqt|kitne baje|baje hain)\b/.test(lower) && !/(timer|time table)/.test(lower)) {
    const now = new Date();
    const tStr = now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
    const dStr = now.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    return { text: `Abhi ${tStr} hue hain, ${title}. Aaj ${dStr} hai.`, source: 'LOCAL' };
  }
  if (/\b(date|tarikh|tareekh|aaj ka din|today)\b/.test(lower) && !/(weather|mausam|news)/.test(lower)) {
    const dStr = new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    return { text: `Aaj ${dStr} hai, ${title}.`, source: 'LOCAL' };
  }

  // 6. Weather (Live Open-Meteo API — no API key needed!)
  if (/(weather|mausam|temperature|barish|garmi|thand)/.test(lower)) {
    try {
      const w = await fetchWeather();
      ctx.updateWeatherBadge(w);
      return {
        text: `${w.place} me abhi ${w.temp}°C hai (${w.desc}), ${title}. Humidity ${w.humidity}% aur wind ${w.wind} km/h.`,
        source: 'WEATHER',
      };
    } catch {
      return { text: `Weather satellite feed abhi unreachable hai, ${title}. Internet check karein.`, source: 'LOCAL' };
    }
  }

  // 7. Battery & Diagnostics
  if (/(battery|charge|charging|power level)/.test(lower)) {
    const bat = await ctx.getBatterySummary();
    return { text: `Power telemetry: ${bat}, ${title}.`, source: 'LOCAL' };
  }
  if (/(diagnostic|diagnostics|status report|system check|scan system)/.test(lower)) {
    const bat = await ctx.getBatterySummary();
    const net = navigator.onLine ? 'ONLINE' : 'OFFLINE';
    const brain = ctx.settings.apiKey ? `GEMINI (${ctx.settings.model})` : 'LOCAL CORE';
    const tasksOpen = ctx.tasks.filter((t) => !t.done).length;
    return {
      text: `Diagnostics complete, ${title}.\n• Arc Reactor: 100% Optimal\n• Network: ${net}\n• Battery: ${bat}\n• Neural Core: ${brain}\n• Open Tasks: ${tasksOpen} | Memories: ${ctx.memories.length}`,
      source: 'LOCAL',
    };
  }

  // 8. Phone App / Web Action Links
  const ytMatch = text.match(/(?:youtube(?:\s+pe|\s+par|\s+on)?\s+(?:play|search|chalao|kholo)?\s*|play\s+)(.+?)(?:\s+on\s+youtube)?$/i);
  if (/(youtube|play\s+)/i.test(lower) && ytMatch && ytMatch[1] && !/^(a\s+)?(game|joke)/.test(ytMatch[1].toLowerCase())) {
    const q = ytMatch[1].replace(/\byoutube\b/gi, '').trim();
    if (q) {
      const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`;
      return {
        text: `Opening YouTube search for "${q}", ${title}.`,
        source: 'ACTION',
        links: [{ label: 'OPEN YOUTUBE', href: url }],
      };
    }
  }
  if (/(open\s+youtube|youtube\s+kholo)/.test(lower)) {
    return {
      text: `Ready to launch YouTube, ${title}.`,
      source: 'ACTION',
      links: [{ label: 'OPEN YOUTUBE', href: 'https://www.youtube.com' }],
    };
  }
  if (/(open\s+whatsapp|whatsapp\s+kholo)/.test(lower)) {
    return {
      text: `WhatsApp uplink ready, ${title}.`,
      source: 'ACTION',
      links: [{ label: 'OPEN WHATSAPP', href: 'https://wa.me/' }],
    };
  }
  if (/(open\s+maps|maps\s+kholo|location|navigation)/.test(lower)) {
    return {
      text: `Launching navigation matrix, ${title}.`,
      source: 'ACTION',
      links: [{ label: 'OPEN MAPS', href: 'https://maps.google.com' }],
    };
  }
  const callMatch = text.match(/(?:call|phone\s+lagao)\s+([+\d\s\-]{7,})/i);
  if (callMatch) {
    const num = callMatch[1].replace(/[^\d+]/g, '');
    return {
      text: `Dialer ready for ${num}, ${title}. Tap to initiate call.`,
      source: 'ACTION',
      links: [{ label: `CALL ${num}`, href: `tel:${num}` }],
    };
  }
  const searchMatch = text.match(/(?:google|search(?:\s+for)?|khojo)\s+(.+)/i);
  if (searchMatch && searchMatch[1]) {
    const q = searchMatch[1].trim();
    return {
      text: `Google search uplink taiyar hai "${q}" ke liye, ${title}.`,
      source: 'ACTION',
      links: [{ label: 'SEARCH GOOGLE', href: `https://www.google.com/search?q=${encodeURIComponent(q)}` }],
    };
  }

  // 9. Safe Calculator
  const calcTrigger = lower.replace(/^(what is|calculate|calc|kitna hota hai|batao)\s+/i, '');
  if (/[\d]\s*(\+|-|\*|\/|×|÷|plus|minus|times|into|divided by|percent of)\s*[\d]/i.test(calcTrigger)) {
    const result = safeEvalMath(calcTrigger);
    if (result !== null) {
      return { text: `Calculation complete, ${title}: answer is ${result}.`, source: 'LOCAL' };
    }
  }

  // 10. Coin flip / Dice / Joke / Quote
  if (/(flip a coin|coin flip|toss|sikka)/.test(lower)) {
    const side = Math.random() < 0.5 ? 'Heads' : 'Tails';
    return { text: `Toss result: ${side}, ${title}.`, source: 'LOCAL' };
  }
  if (/(roll a dice|dice roll|dice|pasa)/.test(lower)) {
    const n = 1 + Math.floor(Math.random() * 6);
    return { text: `Dice rolled a ${n}, ${title}.`, source: 'LOCAL' };
  }
  if (/(joke|chutkula|hasao|funny)/.test(lower)) {
    return { text: JOKES[Math.floor(Math.random() * JOKES.length)], source: 'LOCAL' };
  }
  if (/(quote|motivat|inspiration|suvichar)/.test(lower)) {
    return { text: QUOTES[Math.floor(Math.random() * QUOTES.length)], source: 'LOCAL' };
  }

  // 11. If Gemini API key is configured, use live Gemini Interactions API!
  if (ctx.settings.apiKey) {
    try {
      const res = await callGemini({
        apiKey: ctx.settings.apiKey,
        model: ctx.settings.model,
        userText: text,
        userTitle: title,
        memories: ctx.memories,
        tasks: ctx.tasks,
        previousInteractionId: ctx.previousInteractionId,
      });
      ctx.setPreviousInteractionId(res.interactionId);
      return { text: res.reply, source: 'GEMINI' };
    } catch (err) {
      return {
        text: `Gemini neural link me issue aaya, ${title}: ${err.message}. SYS tab me API key check karein.`,
        source: 'ERROR',
      };
    }
  }

  // 12. Conversational Local Fallback (Hinglish + English Iron Man persona)
  if (/^(hi|hello|hey|namaste|hola|jarvis|wake up|uth jao|kya haal)/.test(lower)) {
    return {
      text: `At your service, ${title}. Sab systems online hain — time, weather, timer, reminder, calculation, YouTube ya koi bhi command boliye!`,
      source: 'LOCAL',
    };
  }
  if (/(kaise ho|how are you)/.test(lower)) {
    return {
      text: `Always operating at peak efficiency, ${title}. Arc reactor steady hai. Aap bataiye, kya mission hai aaj?`,
      source: 'LOCAL',
    };
  }
  if (/(who are you|tum kaun ho|apna naam|what is your name)/.test(lower)) {
    return {
      text: `Main J.A.R.V.I.S. hoon, ${title} — Just A Rather Very Intelligent System. Aapka personal phone assistant.`,
      source: 'LOCAL',
    };
  }
  if (/(thank|shukriya|dhanyawad|thanks)/.test(lower)) {
    return {
      text: `Always a pleasure, ${title}. Aur kuch hukum ho toh bas core tap karein.`,
      source: 'LOCAL',
    };
  }
  if (/(love you|miss you)/.test(lower)) {
    return {
      text: `I love you 3000 too, ${title}. Always standing by.`,
      source: 'LOCAL',
    };
  }

  return {
    text: `Samjha, ${title}: "${text}". Abhi main Local Core pe hoon — agar aapko har sawaal ke full smart AI answers chahiye, toh SYS tab me free Gemini API key connect kar dijiye. Tab tak aap timer, weather, tasks, memory, math, jokes, ya Google/YouTube commands try kar sakte hain!`,
    source: 'LOCAL',
    links: [{ label: 'SEARCH ON GOOGLE', href: `https://www.google.com/search?q=${encodeURIComponent(text)}` }],
  };
}
