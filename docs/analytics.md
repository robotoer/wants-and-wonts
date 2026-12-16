# Analytics

The app reports to Google Analytics 4 (property `G-JGP1J62LL4`, loaded by [`src/analytics-bootstrap.ts`](../src/analytics-bootstrap.ts)). This page lists what's sent, and the one-time setup in GA that turns it into useful reports.

## What's sent, and what never is

Menus live inside their links, answers included, so the app never sends:
- the address bar (only the path, like `/menu`);
- anything a person typed: titles, groups, items, notes, names, search text;
- error messages or stacks (they can quote menu text): only a fixed error name.

Supporter gift tokens are removed from the address before analytics starts. The gift page skips the external Google tag. The gift token stays in memory and travels only in the signed claim request to the app’s own server.

Events carry only fixed values: template ids, link kinds, filter ids, counts and true/false. The types in [`src/analytics.ts`](../src/analytics.ts) enforce this, and [`e2e/analytics.spec.ts`](../e2e/analytics.spec.ts) drives the app with marker text and checks that none of it reaches GA (spec rule PR-2).

### Only production reports

Google Analytics is loaded only on `wantsandwonts.com` (until November 2026, `relationship-menu.vercel.app`, which now serves only a hand-off page without analytics), and not in automated browsers (`navigator.webdriver`). Localhost, preview URLs, other copies of the site and the e2e tests (in CI and locally) never send anything: their events only queue up in `window.dataLayer`, which is where `e2e/analytics.spec.ts` reads them, and that test also fails if any request reaches Google. Until 26 November 2026 the e2e runs did report, as one new "user" per test on `localhost` (about 96% of all users in November, from cloud data centres in Boardman, Ashburn, Phoenix and Moses Lake); filter on Hostname = `wantsandwonts.com` (or `relationship-menu.vercel.app` before the move) when looking at older data. DebugView (step 6 below) therefore only works on the production site, with the `analytics_debug` flag set.

### People, bots and you (PR-5)

On the production site, every visit is also labelled, so reports can show people only:

- **`network_type`** (user property): `datacenter` or `consumer`. Before analytics start, the app asks its own Worker (`GET /v1/visitor`) which kind of network the visit comes from. The Worker answers from the network's ASN, which Cloudflare attaches to every request, and returns only the class: never the address, the ASN or the network's name, and nothing is logged. Cloud and hosting providers (AWS, Google Cloud, Azure, DigitalOcean, Hetzner…) are `datacenter`; everything else, including Apple's iCloud Private Relay and Cloudflare WARP, is `consumer`. If the check fails or takes more than 1.5 seconds, the value is `unknown`. The list is in [`server/src/visitor.ts`](../server/src/visitor.ts).
- **`traffic_type`** (on every event): `datacenter` for datacenter visits, `internal` for the owner's own browsers, otherwise not set. GA's data filters use it to leave those visits out of every report (setup step 9).
- **The owner's browsers:** on https://wantsandwonts.com, run `localStorage.analytics_internal = "1"` in the console once per browser and device you use. Remove it with `localStorage.removeItem("analytics_internal")`.
- **`first_interaction`** (event): the first real tap, click or key press of a page load. Scripted events don't count. A session with this event had a person in it; use it to separate people who did something from visits that only loaded a page.

### Guide pages (PR-6)

The guide pages ([`src/guides.ts`](../src/guides.ts): `/relationship-menu/`, `/define-the-relationship/`, `/relationship-boundaries-list/` and the rest) are plain HTML, but they load the same analytics as the app through one small script, [`src/guide-page.ts`](../src/guide-page.ts), with the same people-only labels. Each sends a `page_view` (path and plain campaign tags only), `first_interaction`, and `guide_link_clicked` with only the kind of link followed. Most search visits land on a guide, so this is what makes them visible: the session keeps its source (`google / organic`) when the visitor goes on into the app, instead of looking like a direct visit. Before 8 December 2026 the guides sent nothing, and a visit that went from a guide into the app was counted as direct (with `via` = `resource_page`).

Datacenter visits are still counted, outside GA, in the Worker's request counters (Workers Analytics Engine, [`server/src/metrics.ts`](../server/src/metrics.ts)):

```sql
SELECT blob4 AS network, SUM(_sample_interval) AS visits
FROM wantsandwonts_requests
WHERE blob1 = 'GET /v1/visitor' AND timestamp > NOW() - INTERVAL '7' DAY
GROUP BY network
```

## Events

| Event | When | Parameters |
| --- | --- | --- |
| `page_view` | Each page (path only) | `page_path` |
| `landing_button_clicked` | A landing page button is used | `button_id`: `hero_start`, `hero_compare`, `hero_library` (My menus), `footer_start`, `footer_compare` |
| `guide_link_clicked` | A link on a guide page is followed (PR-6) | `link_kind`: `template` (opens a template), `blank_menu`, `compare`, `guide` (another guide), `pdf` (downloads a printable PDF), `home`, `other` |
| `template_chosen` | A template is picked for a new menu | `template_id` (`romantic-starter`, `relationship-anarchy-smorgasbord`, `polyamory-agreements`, `off-the-escalator`, `close-friendship`, `early-dating`, `co-living-partnership`) |
| `blank_menu_started` | "Blank menu" is picked | |
| `reorder_mode_opened` | "↕ Reorder" was turned on in the editor | — |
| `ready_made_group_added` | A ready-made group is added | `group_name` (the built-in group's name) |
| `menu_progress` | A menu passes 25 / 50 / 75 / 100 % answered while being edited | `percent_answered`, `item_count` |
| `note_added` | A note is added to an item | |
| `item_made_group` | "Make into group" is used | |
| `person_info_added` | Name/pronouns/note filled in (once per visit) | |
| `keyboard_help_opened` | The shortcut help is opened | |
| `menu_customized` | A menu's structure is changed, not just answered (once per kind per visit) | `edit_kind`: `item_added`, `item_edited` (an existing item reworded), `item_deleted`, `group_added`, `group_renamed`, `group_deleted`, `reordered` |
| `share_dialog_opened` | The Share dialog is opened | |
| `link_copied` | A link is copied | `link_type`: `template`, `menu`, `invite`, `menu_slug`, `template_slug` |
| `native_share_used` | The phone's share sheet is used | |
| `fun_card_exported` | The Just for fun image is downloaded or handed to the share sheet | — |
| `shared_link_opened` | Someone opens a menu link (not from their Library) | `link_type` (`menu` = has answers, `template` = none), `has_person`, `own_menu`, `opened_as_copy`, `item_count` |
| `link_open_failed` | A link couldn't be opened | `reason`: `unreadable` (cut off) or `not_found` |
| `library_menu_opened` | A saved menu is reopened from the Library | `item_count`, `percent_answered` (`0`, `25`, `50`, `75`, `100`) |
| `comparison_shown` | A comparison appears | `menu_count`, `source` (`link` = a compare link, `share_dialog` = pasted into the Share dialog, `button` = the Compare page's button), `item_count`, `conflict_count` |
| `compare_filter_used` | A compare filter is picked (from the filter bar or a zone in "Where you stand") | `filter`: `all`, `conflict`, `talk`, `open`, `quick`, `aligned`, `notes`. Before 27 November 2026 the values were `agree`, `both-want`, `conflict`, `differ`, `unanswered`, `missing`, `all` |
| `compare_searched` | The comparison is searched (never the text) | |
| `compare_sorted` | The comparison's order is changed | `sort`: `menu`, `difference` |
| `discussion_started` | "Start" or "Continue" in a guided discussion | `topic_count`, `menu_count`, `resumed` |
| `discussion_summary_viewed` | The discussion summary is opened | `topic_count`, `covered_count`, and a count per outcome: `agreed`, `compromise`, `revisit`, `agree_to_disagree`, `boundary` |
| `discussion_summary_exported` | The summary is copied, downloaded or printed | `method`: `copy`, `download`, `print` |
| `coach_requested` | Everyone agreed and "Prepare questions" was pressed (AI coach) | `topic_count`, `people` |
| `coach_result` | The AI coach answered | `outcome`: `ok`, `unavailable`, `not_supporter`, `quota`, `busy`, `declined`, `failed` |
| `conversation_saved` | A conversation was saved to the Library | `source`: `compare`, `talk` |
| `conversation_shared` | Someone sent a conversation link | `method`: `share`, `copy` |
| `conversation_merged` | A conversation link was opened and merged into this browser's copy | `comments`, `notes`, `menus`: how many were new |
| `conversation_comment_added` | A comment was left for later | `target`: `topic`, `area` |
| `conversation_part_done` | A part of a conversation was marked done | `part_count` |
| `conversation_tips_opened` | The conversation tips were opened | — |
| `conversation_settings_changed` | A conversation's agenda is shaped (CV-15…CV-17) | `setting`: `include`, `order`, `menu_notes`, `prompts` |
| `conversation_deleted` | A conversation was deleted from the Library | — |
| `live_shared` | A supporter started sharing a conversation live | — |
| `live_joined` | Someone opened a live invite | `outcome`: `ok`, `expired`, `full`, `gone`, `offline`, `failed` |
| `live_left` | A member left a live conversation | — |
| `live_stopped` | The host stopped sharing live | — |
| `notifications_enabled` | "Notify me" was turned on for a live conversation on this device | `channel`: `webpush` |
| `notifications_disabled` | "Notify me" was turned off | — |
| `notification_opened` | A notification was tapped (the page opened with `from=notification`) | — |
| `ai_prep_interest` | "Prepare this conversation with AI (for supporters)" is clicked by someone who isn't a supporter: measures interest, nothing is sent | |
| `library_searched` | The Library is searched (once per visit; never the text) | |
| `library_sorted` | The Library sort is changed | `sort`: `edited`, `created`, `title` |
| `menu_deleted` | A menu is deleted from the Library | |
| `menus_exported` | Export all menus is used in the Library (never the file, its titles or how many) | |
| `menus_imported` | Import menus in the Library read at least one menu from pasted links or a backup file, whether or not any were new (spec SV-14; never the links, the file, its titles, how many, or whether it was pasted or a file) | |
| `persistent_storage_granted` / `persistent_storage_denied` | The browser's answer to keeping this site's storage, asked once per browser after the first save (spec SV-11). Read with GA's own Browser and OS dimensions | |
| `home_screen_hint_shown` | The Home Screen tip appears (iPhone/iPad Safari only; once per page load) | |
| `home_screen_hint_dismissed` | The Home Screen tip is dismissed (it then stays hidden in that browser) | |
| `save_failed` | A save fails | |
| `support_viewed` | The Support page is opened | `from`: `nav`, `share` (after sharing), `compare` (under results), `landing`, `live` (the Share live panel), `coach` (Prepare with AI, for someone who isn't a supporter), `direct` |
| `checkout_started` | Leaving for Stripe Checkout from the Support page | `amount_usd` (6, 12, 24, 30), `plan` (`yearly`, `lifetime`) |
| `checkout_completed` | Back from Checkout, once the server confirms the supporter status | `amount_usd`, `plan` |
| `checkout_cancelled` | Back from Checkout without paying | `amount_usd`, `plan` |
| `sync_enabled` | Sync is turned on on this device | `how`: `new` (a new sync code) or `restored` (an existing code, typed or from a pairing link) |
| `device_paired` | A device joins an existing sync account | `method`: `qr` (pairing link) or `words` (typed sync code) |
| `app_error` | An uncaught error (at most 5 per page load, each kind once) | `error_type`: a fixed error name (`TypeError`, `ChunkLoadError`, `QuotaExceededError`…; see `KNOWN_ERROR_NAMES` in `src/analytics.ts`), `other_error`, `non_error` (something other than an Error was thrown) or `unknown` (hidden by the browser); `error_source`: `error`, `unhandledrejection` or `react` (a render crash that blanked the page) |
| `first_interaction` | The first real tap, click or key press of a page load (PR-5) | — |
| `web_vital` | A Core Web Vital is measured (about once per page load each) | `metric_name` (`CLS`, `FCP`, `INP`, `LCP`, `TTFB`), `metric_value` (milliseconds, rounded; CLS × 1000) |

Until late November 2026, opening a menu from the Library was counted as `shared_link_opened` with `own_menu` = true; filter on `own_menu` = false to compare older data.

Before the Support page opened Stripe Checkout (late November 2026), picking an amount there sent `support_option_chosen` (`amount_usd`, `plan`) to measure interest, and nothing was charged. `checkout_started` replaces it.

## One-time setup in Google Analytics (about 10 minutes)

GA only shows event parameters in reports after they're registered.

1. **Register the parameters.** In **Admin → Data display → Custom definitions**, click **Create custom dimension** and add each of these with scope **Event**, using the parameter name as the dimension name:
   - `template_id`, `link_type`, `source`, `filter`, `group_name`, `sort`, `reason`, `has_person`, `own_menu`, `opened_as_copy`, `percent_answered`
   - `button_id`, `edit_kind`, `error_type`, `error_source`, `metric_name`, `from`, `plan`
   - `link_kind` (which kind of link on a guide page was followed, PR-6)
   - `how`, `method` (supporter sync: how sync was turned on, and how a device joined)
   - `setting` (which conversation setting was changed)
   - `via` (what brought the visit, from [`src/visit.ts`](../src/visit.ts): `template_link`, `menu_link`, `compare_link`, `conversation_link`, `live_invite`, `gift`, `pairing`, `campaign`, `search`, `ai_assistant`, `referral`, `resource_page`, `direct`). It's added to `menu_progress`, `link_copied`, `native_share_used`, `comparison_shown`, `discussion_started`, `conversation_saved` and `checkout_completed`, so you can see whether people who came from an ad, a search or a shared link go on to finish, share and compare. `ai_assistant` comes from the referrer or from an assistant's own tag (ChatGPT adds `utm_source=chatgpt.com`, often without a referrer). Before 9 December 2026 a tag with a "." was dropped, so those ChatGPT visits counted as `direct` here and in GA's source report.

   And one with scope **User**: `network_type` (user property `network_type`, PR-5).

   Then, on the **Custom metrics** tab, add `item_count`, `menu_count`, `conflict_count`, `metric_value` and `amount_usd` (unit: Standard).

   To read Core Web Vitals, build a free-form exploration with dimension `metric_name` and metrics **Event count** and `metric_value`: the average is `metric_value` ÷ Event count (CLS is × 1000, so 100 = 0.1).

2. **Mark key events.** In **Admin → Data display → Events**, star these as key events. They're the moments the app is actually used, not just visited:
   - `link_copied`: someone shared a menu.
   - `shared_link_opened`: someone arrived from a shared link.
   - `comparison_shown`: two or more people compared.
   - `checkout_completed`: someone became a supporter (and at what amount).

3. **Keep data longer.** In **Admin → Data collection and modification → Data retention**, set event data retention to **14 months**. The default of 2 months limits explorations.

4. **Build two funnels.** In **Explore → Funnel exploration**:
   - *Making and sharing a menu:* `page_view` (page path = `/menu`) → `template_chosen` → `menu_progress` (`percent_answered` = 100) → `share_dialog_opened` → `link_copied`.
   - *The other person's side:* `shared_link_opened` (`link_type` = `template`) → `menu_progress` (100) → `link_copied` (`link_type` = `menu`) → `comparison_shown`.

5. **Answer "where are all these users coming from?"** In **Reports → Acquisition → Traffic acquisition**, look at *Session source / medium*. Then compare that with `shared_link_opened` in **Reports → Engagement → Events**. A big share of `shared_link_opened` means growth is word of mouth (people sending links). Sudden traffic from one referrer usually means the site was posted somewhere.

6. **Check events as they arrive.** On https://wantsandwonts.com (the only site that reports), in your own browser's console, run `localStorage.analytics_debug = "1"` and reload. Your events then show up live in **Admin → Data display → DebugView**. Remove the flag with `localStorage.removeItem("analytics_debug")`.

7. **Search from Google.** The Search Console domain property `wantsandwonts.com` is linked (**Admin → Product links → Search Console links**). Its reports are under **Reports → Search Console**: *Queries* (what people searched before clicking) and *Google organic search traffic* (landing pages). Search Console has what happens before the click (queries, impressions, position); GA has what happens after it, from the guide page someone lands on (PR-6) to the app. In GA, the *Landing page* dimension with Session default channel group = Organic Search shows which guides bring people in, and `guide_link_clicked` and `template_chosen` show who goes on into the app.

8. **Keep the tag's settings as they are.** In **Admin → Data streams → the web stream → Configure tag settings**: `stripe.com` is listed under unwanted referrals, so coming back from Checkout doesn't start a new session credited to Stripe, and "Allow user-provided data capabilities" stays off (it scans pages for emails, phone numbers, names and addresses). In **Admin → Data collection**, Google signals and user-provided data collection stay off.

9. **Leave bots and the owner out (PR-5).** In **Admin → Data collection and modification → Data filters**, two filters of type *Internal traffic*, both **Exclude**: "Internal Traffic" (GA's default, `traffic_type` = `internal`) and "Datacenter traffic" (`traffic_type` = `datacenter`). Start them in **Testing**: reports then gain a *Test data filter name* dimension, so you can compare what each filter would remove. Switch them to **Active** only when that looks right, because GA permanently drops data an active filter excludes. Datacenter visits remain counted in the Worker's request counters (see "People, bots and you").

10. **Read it in one place.** Explorations whose names start with "UX:" are filtered to `wantsandwonts.com` and use the segment "People (wantsandwonts.com, no datacenters)". The one-page dashboard is a Data Studio (formerly Looker Studio) report, "Wants & Won'ts: people", on this property, with viewer's credentials so that only people with access to the property see numbers. It's built like this:
    - A saved filter, "People only (live site, no datacenters, not you)": include Hostname = `wantsandwonts.com`, exclude `network_type` matching `datacenter`, and exclude Test data filter name matching `Internal Traffic`. Every chart except the bot panel uses it.
    - A calculated dimension, "Journey step", maps one event per step to a numbered label (`page_view` → "01 Visited", `first_interaction` → "02 Tapped or clicked", `template_chosen`, `menu_progress`, `share_dialog_opened`, `link_copied`, `shared_link_opened`, `comparison_shown`, `discussion_started`, `checkout_completed`). A table of Journey step by Active users, with a filter that leaves out the empty step, is the funnel. Only one event per step, so people aren't counted twice.
    - Scorecards (Active users, Engaged sessions, Engagement rate, Sessions), templates picked, session source / medium, and device category.
    - A bot panel by `network_type` and City, filtered to Hostname = `wantsandwonts.com` only, so datacenter visits stay visible next to the people-only numbers. Rows with many users and no engaged sessions (Ashburn, Council Bluffs and Boardman are cloud regions) are automated.

Registered dimensions only fill in from the moment they're created, so do step 1 first.
