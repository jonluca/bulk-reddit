const config = require('./config.js');
const express = require('express');
const fs = require('fs');
const helmet = require('helmet');
const path = require('path');
const PDFDocument = require('pdfkit');
const RedditClient = require('./reddit-client');

const apiWrapper = require('./utils/wrapper.js');

const app = express();
const dataDirectory = path.join(__dirname, 'data');

app.use(helmet({contentSecurityPolicy: false}));
app.use('/', express.static(path.join(__dirname, 'public')));

const reddit = new RedditClient({
  userAgent: 'BulkReddit/1.0',
  clientId: config.secret.client_id,
  clientSecret: config.secret.secret,
  refreshToken: config.secret.refresh
});
apiWrapper(app);

app.get('/', function (req, res) {
  res.status(200).render('index.ejs');
});

app.post('/download', async function (req, res) {
  const requestedTime = String(req.body.time || '').toLowerCase();
  const time = validTime(requestedTime) ? requestedTime : 'all';
  const fileType = req.body.file;
  const subreddit = req.body.subreddit;
  const sortByType = {
    Hot: 'hot',
    Top: 'top',
    New: 'new',
    Controversial: 'controversial'
  };
  const sort = sortByType[req.body.type] || 'top';

  try {
    const data = await reddit.getListing(subreddit, sort, time);
    parseData(data, fileType, res);
  } catch (error) {
    console.error(error.message);
    res.status(502).send({error: 'Could not load posts from Reddit.'});
  }
});

function validFile(file) {
  return /^\d+\.(pdf|txt)$/.test(file);
}

app.get('/data/:file', function (req, res) {
  if (!validFile(req.params.file)) {
    res.status(403).send('Not allowed');
    return;
  }

  res.download(path.join(dataDirectory, req.params.file));
});

function validTime(time) {
  return ['hour', 'day', 'week', 'month', 'year', 'all'].includes(time);
}

function writeToText(stream, data) {
  stream.write(`${data.title} - /u/${data.author.name}\n`);
  stream.write(`https://reddit.com${data.permalink}\n`);
  stream.write('----------------------------------------\n\n');
  stream.write(`${data.selftext}\n\n\n`);
}

function writeToPdf(document, data) {
  const url = `https://reddit.com${data.permalink}`;
  document.fontSize(16).fillColor('black').text(`${data.title} - /u/${data.author.name}`);
  document.moveDown(0.25);
  document.fontSize(10).fillColor('blue').text(url, {link: url, underline: true});
  document.moveDown(0.5);
  document.fillColor('black').text('----------------------------------------');
  document.moveDown(0.5);
  document.fontSize(11).text(data.selftext || '');
  document.moveDown(2);
}

function createDataIfDoesntExist() {
  fs.mkdirSync(dataDirectory, {recursive: true});
}

function parseData(data, fileType, res) {
  createDataIfDoesntExist();
  const timestamp = Date.now();
  let amountAdded = 0;

  if (fileType === 'txt') {
    const filename = `${timestamp}.txt`;
    const stream = fs.createWriteStream(path.join(dataDirectory, filename));
    stream.on('finish', function () {
      res.status(200).send({url: `data/${filename}`});
    });
    stream.on('error', function () {
      res.status(500).send({error: 'Could not create the download.'});
    });

    for (const post of data) {
      if (post.is_self && !post.distinguished) {
        writeToText(stream, post);
        if (++amountAdded >= 100) {
          break;
        }
      }
    }
    if (amountAdded === 0) {
      stream.write('Invalid subreddit or no self-posts to be found!\n');
    }
    stream.end();
    return;
  }

  const filename = `${timestamp}.pdf`;
  const stream = fs.createWriteStream(path.join(dataDirectory, filename));
  const document = new PDFDocument({margin: 50});
  document.pipe(stream);
  document.fontSize(24).text('Reddit offline cache');
  document.moveDown();

  for (const post of data) {
    if (post.is_self && !post.distinguished) {
      writeToPdf(document, post);
      if (++amountAdded >= 100) {
        break;
      }
    }
  }
  if (amountAdded === 0) {
    document.fontSize(16).text('Invalid subreddit or no self-posts to be found!');
  }

  stream.on('finish', function () {
    res.status(200).send({url: `data/${filename}`});
  });
  stream.on('error', function () {
    res.status(500).send({error: 'Could not create the download.'});
  });
  document.end();
}
