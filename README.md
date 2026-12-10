# MyHomePage

A customizable daily dashboard inspired by the attached student dashboard concept. It is a static website with no build step or package dependencies.

## Run locally

Open `index.html` in a modern browser. Add the Weather widget, click **Set location**, and enter a city. Weather lookup uses the Open-Meteo geocoding and forecast APIs and needs an internet connection; no API key is needed for personal, non-commercial use. The rest of the dashboard works locally.

## Dashboard features

- Live local date and time.
- Weather by city, with current temperature and the day's high and low.
- Monthly calendar and agenda. Use **Import calendar** to load an `.ics` file; imported events are saved in this browser. The calendar’s selected-day view is separate from the **Today** task list, which always shows today’s arrangements.
- An empty Today’s Tasks list where you can add tasks with completion checkboxes.
- Notes saved as you type.
- Add or remove widgets, drag their headings to position them freely, and drag a widget’s lower-right grip to resize it. Layouts are saved in this browser; on narrow screens widgets stack vertically for readability.
- Repeatable photo tiles: each time you add a Photo widget it starts blank, and the uploaded photo fills that tile. The × removes that tile on hover. Photos are saved separately in this browser. Dashboard settings also include background presets and a custom background color.
- The dashboard starts empty. Follow the **Get started here** arrow to add a widget; the tip disappears after the first widget is added. Use the bottom-right settings menu to choose free movement or a 16px/40px grid, enable alignment snapping, or reset all dashboard data to defaults.

## Personal data

Tasks, notes, imported calendar events, widget visibility, layout, and background choice are stored in this browser. Uploaded photos are stored in the browser’s IndexedDB photo library. They are not sent to a server. Weather requests send the city name and coordinates to Open-Meteo. **Reset everything** clears saved dashboard data, photos, and background choice and returns to the empty start screen.

The calendar importer reads event titles, start dates, and start times from `.ics` files, and expands common daily, weekly, and monthly recurrence rules for up to one year. Calendar-specific time zones and advanced recurrence exceptions are not fully interpreted yet.

## Customize the look

Edit `styles.css` for colors and layout. The widget markup lives in `index.html`, and behavior lives in `script.js`.
