# The website

This folder turns the numbered topic folders in this repository into a website. You don't need to touch it to add material.

## Add something new

Upload a PDF or PowerPoint to a topic folder, as you do now. The site updates a few minutes later.

- **New topic:** add a folder that starts with two digits, such as `09-History`. Titles, descriptions and colors are set in `website/site.yml`.
- **Titles** come from file names. Endings such as `-Learning-Guide` and `-Concepts` are dropped.
- **A guide and a deck with the same name** become one lesson: `Topic-Learning-Guide.pdf` and `Topic-Concepts.pptx`.
- **A lesson with more parts** (quiz, flashcards, video): make a folder inside the topic and put the files in it.
- Start a name with `_` to keep it off the site.

| File | On the site |
|---|---|
| `.pdf` | Opens in the page |
| `.pptx` `.docx` | Shown as a PDF, original available to download |
| `.ipynb` | Readable notebook, with saved outputs |
| `.md` | A written lesson. Math goes between dollar signs: `$x^2$` |
| `.html` | An interactive page. Keep everything in the one file |
| Pictures, `.mp3`, `.mp4` | Shown or played in the page |
| Anything else | A download |

Files over 25 MB can't be opened on the site. Compress them, or put videos on YouTube (unlisted) and link them from a `lesson.md`:

```
---
title: Compound growth
description: Why starting early beats saving more.
level: Beginner
minutes: 15
video: https://www.youtube.com/watch?v=VIDEO_ID
links:
  - title: Where to read more
    url: https://example.com
---
Your introduction goes here.
```

`quiz.yml` (the answer must be copied exactly from the options):

```
questions:
  - question: What is 2 + 2?
    options: ["3", "4"]
    answer: "4"
    why: Two pairs make four.
```

`flashcards.yml`:

```
cards:
  - front: What is a loss function?
    back: A number that says how wrong the model is.
```

Change the site name in `site.yml`. Topic colors: green, blue, plum, marigold, teal, slate, rose, coral. Home page sections are set under `groups:` in `site.yml`.

## Turn it on

In the repository, go to **Settings > Pages** and set **Source** to **GitHub Actions**. Then go to **Actions > Publish website > Run workflow**. The address appears there when it finishes.

## Preview on your computer

Needs Node 22.23.4 or newer, and LibreOffice for PowerPoint files. In the `website` folder:

```
npm install
npm run preview
```

## Private option: family login

The GitHub Pages site is open to anyone with the address. For a login instead, replace `.github/workflows/publish.yml` with `website/private-option/publish.yml`, turn Pages off under **Settings > Pages**, and make the repository private. Then:

1. **Cloudflare.** Create a free account and open **Workers & Pages** once so it assigns you a `workers.dev` address. Create an API token from the **Edit Cloudflare Workers** template. In the GitHub repository, under **Settings > Secrets and variables > Actions**, add two *secrets*: `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. Then open **Actions > Publish > Run workflow**. This publishes the empty page.
2. **Login.** In Cloudflare, set up Zero Trust (free plan) if asked. Open **Workers & Pages > learning-library > Access**, choose **Protect this Worker behind Access**, then **All traffic**. Pick the **Cloudflare account** policy for now, which lets only you in. Next, edit the Access application in Zero Trust: make sure the one-time PIN login method is on, and add an **Allow** policy that includes **Emails**, listing each family member's address.
   **Do not use "Email domain" with gmail.com. That would let in anyone with a Gmail account.**
3. **Publish.** In GitHub, on the same settings page, add a *variable* (not a secret) called `SITE_URL` with your full address, such as `https://learning-library.yourname.workers.dev`. Run the workflow again. Your library is live.
4. **Check.** Open the address in a private browser window. You should see a login page.


Progress and quiz scores are saved in each person's own browser.
