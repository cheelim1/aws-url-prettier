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

If AWS returns HTTP 400 during sign-in, open the original filtered report and choose **Copy compressed report link**. Both browsers need version 1.2 or later with site access enabled for the AWS console. The recipient should open the link in a new tab and select the same account. The link uses the recipient's session independently of the SSO setting.

The extension compresses the report settings locally and restores them on the signed-in Cost Explorer page. Anyone with the link can decode those settings, including tag names and filter values. AWS permissions still determine which costs appear. Without the extension, AWS may show an unfiltered view. Check the dates and filters before using the figures.

**Copy URL** still creates a standard link. If sign-in fails, open Cost Explorer first and paste the standard or compressed link into **Open a report in this account** in the extension.
