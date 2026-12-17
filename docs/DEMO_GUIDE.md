# FindIt demo guide

**Allow about 4½ minutes.** Use the fictional seed and the bundled item photo. Install dependencies and start the demo before recording. On Windows, run [START-DEMO.bat](../START-DEMO.bat). Elsewhere, follow the [portable demo setup](../README.md#demo-and-administrator-setup).

Open the ignored `.local/demo/credentials.json` file locally and sign in to separate browser profiles as Riley Demo, Sam Demo, and Demo Moderator. Keep a fourth window signed out for the public view. Keep the credentials file outside the recording. Use a fresh demo instance for a repeatable run because the sequence records a claim, a recovery, and moderation actions.

| Time | Demonstration |
| --- | --- |
| 0:00–0:30 | In the signed-out **Browse** view, show the lost and found cards. Search for **Teal water bottle**, open Sam’s found report, and note its incident date. |
| 0:30–1:20 | As **Riley Demo**, choose **Report a lost item**. Enter **Teal insulated water bottle** as the title, **Accessories** as the category, **Main Library** as the location, and the date from the found report. Use a fictional public description such as “A teal bottle left near the first-floor study tables.” Attach the [bundled bottle photo](../server/demo-assets/bottle.webp) and select **Publish report**. |
| 1:20–1:55 | Open the new report from **My reports**. Under **Potential matches**, show Sam’s teal water bottle and its **92 / 100 similarity**. Explain the four signals and open the found report from its match card. |
| 1:55–2:25 | Select **Submit an ownership claim**. Use fictional evidence such as “In this demo, a tiny compass is etched beneath the cap.” Submit and show the private confirmation. Switch to the signed-out report to show that the evidence is absent from public view. |
| 2:25–3:00 | As **Sam Demo**, open **Claims → Received claims**. Choose Riley’s **Pending** claim for **Teal water bottle**. Read the evidence, select **Accept claim**, then **Confirm acceptance**. The seed’s competing pending claim is rejected in the same transaction. |
| 3:00–3:20 | Describe the fictional handoff. Select **Open report for recovery**, then **Mark recovered**, and show the **Recovered** status. |
| 3:20–4:05 | As **Demo Moderator**, open **Moderation** and search for **Navy zippered notebook**. Select **Hide report**, enter “Temporarily hidden for demo review,” and confirm. Refresh its public listing or bookmarked details to show that it is unavailable. Select **Restore report**, enter “Demo review complete,” and confirm. Open **View history** to show both entries. |
| 4:05–4:30 | Show the [qualification results](FINAL_VERIFICATION.md) and [test plan](TEST_PLAN.md). Explain the disposable MongoDB replica sets, browser workflows, participant-only claim evidence, role checks, image validation, and transactional audit history. |

The example uses seeded accounts, fictional ownership evidence, and an original item photo included in the repository. See the [demo seed and startup notes](../HOW-TO-RUN.md#demo-accounts).
