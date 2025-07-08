const express = require("express");
const app = express();
const cors = require("cors");
const dotenv = require("dotenv");
const port = 3000;
const { MongoClient, ServerApiVersion, ObjectId } = require("mongodb");
dotenv.config();

// Middleware
app.use(cors());
app.use(express.json());

const stripe = require("stripe")(process.env.PAYMENT_GATEWAY_KEY, {
	apiVersion: "2025-05-28.basil",
});

const uri = `mongodb+srv://${process.env.DB_USER}:${process.env.DB_PASS}@cluster0.0kt3v1x.mongodb.net/?retryWrites=true&w=majority&appName=Cluster0`;

const client = new MongoClient(uri, {
	serverApi: {
		version: ServerApiVersion.v1,
		strict: true,
		deprecationErrors: true,
	},
});

async function run() {
	try {
		// Connect the client to the server	(optional starting in v4.7)
		await client.connect();
		// Send a ping to confirm a successful connection
		await client.db("admin").command({ ping: 1 });
		console.log(
			"Pinged your deployment. You successfully connected to MongoDB!"
		);

		// app.post("/create-payment-intent", async (req, res) => {
		// 	const amountInCents = req.body.amountInCents;
		// 	try {
		// 		const paymentIntent = await stripe.paymentIntents.create({
		// 			amount: amountInCents, // Amount in cents
		// 			currency: "usd",
		// 			payment_method_types: ["card"],
		// 		});

		// 		res.json({ clientSecret: paymentIntent.client_secret });
		// 	} catch (error) {
		// 		res.status(500).json({ error: error.message });
		// 	}
		// });
	} finally {
		// Ensures that the client will close when you finish/error
		// await client.close();
	}
}
run().catch(console.dir);

app.get("/", (req, res) => {
	res.send("Hello Reader....");
});

app.listen(port, () => {
	console.log(`Newspaper app listening on port ${port}`);
});
