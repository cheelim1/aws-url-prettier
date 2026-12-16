# AWS URL Prettier

This is a simple fun project to build a chrome extension to make it slightly easier to share AWS links with [AWS multi session support](https://docs.aws.amazon.com/awsconsolehelpdocs/latest/gsg/multisession.html) enabled. 

## Chrome Extension
1. Clone this repo. Or download the [zip file](https://github.com/cheelim1/aws-url-prettier/archive/refs/heads/main.zip)
2. Go to google chrome [Manage extensions](chrome://extensions/)
3. Enable Developer mode
4. Load unpacked and click on this project.
5. Reload your browser and you can now try it out in your AWS console.

Or just follow this [link](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked)

### Why is it called aws url prettier?
Cuz, i can't think of a better name while building this and naming is hard.

### Sharing a filtered Cost Explorer view

Choose **Copy AWS report link** to share filters and dates with colleagues who have access to the same AWS account. Recipients can open standard AWS links without this extension. Multi-session users should select the intended account and role.

If AWS returns HTTP 400 for a long link, expand **Long link fails at sign-in?** and select **Copy sharing instructions**. Send the entire message as plain text. It includes a short Cost Explorer link and the full report fragment. After signing in, the recipient pastes the fragment over the existing `#` and everything after it in the address bar. This preserves their session hostname and keeps the filters out of the sign-in URL. No extension is required on their browser.

**Compressed link** is optional. It uses the recipient’s session independently of the SSO setting and requires AWS URL Prettier 1.2+ with AWS console site access on both browsers. Without the extension, AWS may show an unfiltered view. Open the compressed link in a new tab or paste it into **Open a report in this account** in the extension.

Anyone with either link can read the report settings, including tags and filter values. AWS permissions determine which costs appear. Check the account, dates and filters before using the figures.
