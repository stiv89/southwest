# Guion ~10 min — Stakeholder briefing (Dec 1)

**Slides:** `http://localhost:5173/present.html` (F = fullscreen)  
**App:** `https://southwest-six.vercel.app`  
**Total:** ~9–10 min hablado + dejar 3–4 min para demo en vivo si el tiempo aprieta.

---

## 00 Cover (~30 s)

Buenos días. Soy Esteban Jara. Este es el cierre de la **fase 1** de tres meses: explorar una solución con IA para el impacto de **retrasos y interrupciones ligadas al clima** en operaciones de aerolínea. Hoy no vendemos dispatch automático; mostramos un **escritorio de ops** con agentes y **aprobación humana**.

---

## 01 About this project (~1 min)

El problema: cuando el clima empuja retrasos, programas de la FAA o un **ground stop**, el equipo decide con información incompleta. El riesgo es inventar capacidad, pista o un aeropuerto “ganador”.

En fase 1 construí un prototipo acotado al brief del curso: **MCI**, ground stop **12:20**, vuelo **A31** en el aire. Dos agentes leen herramientas locales; una recomendación; la persona aprueba o rechaza. Nada mueve aviones reales.

---

## 02 The case (~1 min)

Miércoles 12:20: de retraso en tierra a **ground stop**. A31 viene de Denver. Alternativas del brief: STL, OMA, DSM, ICT, TUL — **sin** decir cuál es operacionalmente segura. Capacidad, combustible, handling: **desconocido a propósito**, como en ops real temprano en un evento.

---

## 03 My approach (~45 s)

Tres reglas: no rellenar huecos con ficción; dividir ops y pasajeros; **human gate** y auditoría. Aprobar solo registra un plan simulado.

---

## 04 Agent architecture (~1 min)

Orquestador → Flight Ops, luego Customer Service → fusión → Decision + Audit. Puter solo ayuda a redactar **después** de que las tools respondan; no elige aeropuerto.

*(Señalar el diagrama en slide.)*

---

## 05 Tools overview (~45 s — no leer cada bullet)

Una slide: mocks en `src/tools`, ops primero y CS después con la misma lista de alternates. Mensaje: huecos visibles, borrador de pasajeros **no enviado**, ningún tool declara un aeropuerto seguro.

---

## 06 The desk (~45 s)

UI: Ops Intelligence, escenario Ground stop, sidebar Decision y Audit. React + Vite, JSON del curso, mocks.

---

## 07 Challenges & wins (~1 min)

**Retos:** datos del syllabus sin ranking seguro; Puter y sign-in; dos agentes sin que uno “decida” el divert; mantener MCI grounded tras approve.

**Logros:** pipeline completo, huecos visibles, outage en diversion tool, deploy y demo lista.

---

## 08–09 Live demo (~3–4 min) — **prioridad si el tiempo falta**

1. Ground stop → Run Agents (Puter si pide login).  
2. Decision: nombre → Approve o Reject.  
3. Audit: historial y tools.

Decir en voz alta: **MCI sigue Grounded**; el draft de pasajeros **no se envía**.

*(Slide 09: iframe; si falla red, usar QR en el teléfono.)*

---

## 10 Phase 2 ask (~1 min)

Con fase 2 pediría: más inputs de clima/FAA y reglas de política; piloto en shadow con supervisores; integraciones en sandbox — siempre con humano en el loop.

---

## 11 Thanks (~20 s)

Gracias. Preguntas sobre límites del simulador, agentes o auditoría.

---

## Q&A rápido (5 min)

| Pregunta | Respuesta corta |
|----------|-----------------|
| ¿Despacha aviones? | No. Solo simulación + registro. |
| ¿Por qué no rankean alternates? | El brief no da datos para declarar uno seguro. |
| ¿Y el clima? | El caso es ground stop; el producto apunta a interrupciones donde el clima es causa frecuente. |
| ¿Puter sin API key? | Sí; puede pedir cuenta Puter la primera vez. |