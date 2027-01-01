const express = require('express');
const cors = require('cors');
const cron = require('node-cron');
const fetch = require('node-fetch'); // Import node-fetch to make HTTP requests
const rateLimit = require('express-rate-limit'); // Import express-rate-limit
const app = express();
const port = 8080;

app.set('trust proxy', 1); // Add this line to trust the first proxy

// State copied from the 12/31 11 PM log, so a redeploy keeps the current puzzle
let randomNumbers = [ 0, 15, 54, 28, 5 ];
let memberData = {}; // Variable to store the fetched data
let pastAnswer = [
[ 40, 14, 63, 77, 0 ],
[ 18, 60, 68, 19, 0 ],
[ 17, 74, 30, 27, 0 ],
[ 72, 51, 67, 47, 2 ],
[ 49, 50, 45, 59, 4 ],
[ 35, 38, 78, 62, 0 ],
[ 79, 75, 44, 33, 0 ],
[ 34, 11, 52, 69, 1 ],
[ 8, 13, 37, 73, 3 ],
[ 0, 15, 54, 28, 5 ]]; // Stores past sets of random numbers
let generationCounter = 10; // Tracks the number of sets generated



// Configure rate limiting: 400 requests per 10 mins
const limiter = rateLimit({
    windowMs: 1 * 60 * 1000,
    max: 500,
    message: 'Too many requests from this IP, please try again later.',
});

// Apply rate limiting to all requests
app.use(limiter);

// Middleware to handle CORS
app.use(cors());
// Middleware to serve static files
app.use(express.static('public'));

// Function to fetch member data from DigitalOcean Space
async function fetchMemberData() {
    try {
        const response = await fetch('https://hololive-assets.sfo3.digitaloceanspaces.com/hololive-json-file/hololive_members.json');
        if (!response.ok) throw new Error('Failed to fetch member data');
        const data = await response.json();
        memberData = data; // Store the fetched data
        console.log('Member data fetched and stored');
    } catch (error) {
        console.error('Error fetching member data:', error);
    }
}

// Function to generate 4 unique random numbers
function generateRandomNumbers() {

    const usedNumbers = new Set();

    pastAnswer.forEach(set => {
        set.slice(0, 4).forEach(num => usedNumbers.add(num));
    });

    const numbers = [];

    while (numbers.length < 4) {
        const number = Math.floor(Math.random() * 81);
        if (!numbers.includes(number) && !usedNumbers.has(number)) {
            numbers.push(number);
        }
    }

    return numbers;
}

function generateUnlimitedModeNumbers() {
    const numbers = new Set();

    while (numbers.size < 4) {
        numbers.add(Math.floor(Math.random() * 81));
    }

    return [...numbers];
}

// Function to check if a set of numbers exists in pastAnswer
function isDuplicate(newNumbers) {
    const newSet = newNumbers.slice(0, 4).sort(); // Sort the first 4 numbers
    return pastAnswer.some(pastSet => {
        const pastSetSorted = pastSet.slice(0, 4).sort(); // Sort past first 4 numbers
        return JSON.stringify(newSet) === JSON.stringify(pastSetSorted); // Compare sets
    });
}

function getSongList(member) {
    return [...new Set(
        (member?.Song_link || '')
            .split(',')
            .map(s => s.trim())
            .filter(Boolean)
    )];
}


// Today's member and song, chosen together on the server
let daily = null;

function pickDaily() {
    const member = Object.keys(memberData)[randomNumbers[1]];
    const songs = getSongList(memberData[member]);
    if (songs.length) daily = { member, song: songs[randomNumbers[4] % songs.length] };
}

// Fetch data when the server starts
fetchMemberData().then(pickDaily);

// Every day at 11 PM Pacific: refresh member data, THEN pick the new member
cron.schedule('0 23 * * *', async () => {
    await fetchMemberData();

    let newNumbers;

    // Ensure the new set of numbers is not in pastAnswer
    do {
        newNumbers = generateRandomNumbers();
    } while (isDuplicate(newNumbers));

    // Update randomNumbers and pastAnswer
    randomNumbers = newNumbers;
    pastAnswer.push(newNumbers);
    // Song index selection
    const membersArray = Object.values(memberData);
    const dailyMember = membersArray?.[randomNumbers[1]];

    let songIndex = 0;

    if (dailyMember?.Song_link) {

        const songList = [...new Set(
            dailyMember.Song_link
                .split(',')
                .map(s => s.trim())
        )];

        songIndex = Math.floor(Math.random() * songList.length);
    }

    // ✅ Push song index as 5th element
    randomNumbers.push(songIndex);
    generationCounter++;

    console.log('Random numbers updated:', randomNumbers);
    console.log('Past answers:', pastAnswer);
    console.log('Generation counter:', generationCounter);

    // Reset pastAnswer and generationCounter if it reaches 19
    if (generationCounter === 19) {
        pastAnswer = [];
        generationCounter = 0;
    }

    pickDaily();
}, {
    scheduled: true,
    timezone: "America/Los_Angeles"
});

app.get('/daily', (req, res) => {
    if (!daily) return res.status(503).json({ error: 'Daily member not ready' });
    res.set('Cache-Control', 'no-store');
    res.json(daily);
});

// Endpoint to get the current random numbers
app.get('/randomMember', (req, res) => {
    res.status(200).json(randomNumbers);
});

// Unlimited mode: server picks the member AND the song, sends names
app.get('/unlimitedMember/v2', (req, res) => {
    const names = Object.keys(memberData);
    if (names.length === 0) {
        return res.status(503).json({ error: 'Member data not available' });
    }

    const member = names[Math.floor(Math.random() * names.length)];
    const songs = getSongList(memberData[member]);
    if (songs.length === 0) {
        return res.status(500).json({ error: 'No songs for member' });
    }

    const song = songs[Math.floor(Math.random() * songs.length)];

    res.set('Cache-Control', 'no-store'); // never reuse a cached answer
    res.json({ member, song });          // e.g. { "member": "Tokino Sora", "song": "sora3" }
});

// stream mode unlimited answer
app.get('/unlimitedMember/name', (req, res) => {
    const names = Object.keys(memberData);
    if (names.length === 0) return res.status(503).json({ error: 'Member data not available' });

    const member = names[Math.floor(Math.random() * names.length)];
    res.set('Cache-Control', 'no-store');
    res.json({ member });
});

// Endpoint to get the current unlimited mode random number
app.get('/unlimitedMember', (req, res) => {

    const numbers = generateUnlimitedModeNumbers();

    const membersArray = Object.values(memberData);

    const member = membersArray?.[numbers[1]]; // use first member like daily

    let songIndex = 0;

    if (member?.Song_link) {

        const songList = [...new Set(
            member.Song_link
                .split(',')
                .map(s => s.trim())
        )];

        songIndex = Math.floor(Math.random() * songList.length);
    }

    // ✅ Add song index to the same numbers array
    numbers.push(songIndex);

    // ✅ Return only one structured object
    res.status(200).json(numbers);
});

// Endpoint to get the member data
app.get('/members', (req, res) => {
    if (Object.keys(memberData).length === 0) {
        return res.status(503).json({ error: 'Member data not available' });
    }
    res.status(200).json(memberData);
});

app.listen(port, () => {
    console.log(`Server running at http://localhost:${port}`);
});

// Serve HTML pages
app.get('/', (req, res) => {
    res.sendFile(__dirname + '/public/home.html');
});

app.get('/classic', (req, res) => {
    res.sendFile(__dirname + '/public/classic.html');
});

app.get('/fanbase', (req, res) => {
    res.sendFile(__dirname + '/public/fanbase.html');
});

app.get('/music', (req, res) => {
    res.sendFile(__dirname + '/public/music.html');
});

app.get('/stream', (req, res) => {
    res.sendFile(__dirname + '/public/stream.html');
});

app.get('/credits', async (req, res) => {
    try {
        const response = await fetch('https://hololive-assets.sfo3.digitaloceanspaces.com/Credits/Credits-page.pdf');
        if (!response.ok) throw new Error('Failed to fetch PDF');

        // Set the content type to PDF
        res.setHeader('Content-Type', 'application/pdf');

        // Pipe the PDF response to the client
        response.body.pipe(res);
    } catch (error) {
        console.error('Error fetching PDF:', error);
        res.status(500).send('Failed to fetch PDF');
    }
});