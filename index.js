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

const stripe = require("stripe")(process.env.PAYMENT_GATEWAY_KEY);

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
		const db = client.db("newspaperDB");
		const usersCollection = db.collection("users");
		const publishersCollection = db.collection("publishers");
		const articlesCollection = db.collection("articles");

		// Fetch all publishers from the database
		app.get("/publishers", async (req, res) => {
			try {
				const publishers = await publishersCollection.find({}).toArray(); // Get all publishers
				res.status(200).json(publishers); // Send back the publishers list
			} catch (error) {
				console.error("Error fetching publishers:", error);
				res.status(500).json({ message: "Failed to fetch publishers." });
			}
		});

		app.post("/publishers", async (req, res) => {
			const { publisherName, logoUrl } = req.body;

			if (!publisherName || !logoUrl) {
				return res
					.status(400)
					.json({ message: "Missing publisher name or logo." });
			}

			try {
				const existingPublisher = await publishersCollection.findOne({
					publisherName,
				});
				if (existingPublisher) {
					return res.status(400).json({ message: "Publisher already exists." });
				}

				const result = await publishersCollection.insertOne({
					publisherName,
					logoUrl,
				});

				res.status(201).json({
					message: "Publisher added successfully",
					insertedId: result.insertedId,
				});
			} catch (error) {
				console.error("Error adding publisher to DB:", error);
				res.status(500).json({
					message: "Internal server error during publisher creation.",
				});
			}
		});
		app.get("/users", async (req, res) => {
			try {
				const users = await usersCollection.find({}).toArray();
				res.status(200).json(users);
			} catch (error) {
				console.error("Error fetching users:", error);
				res.status(500).json({ message: "Failed to fetch users." });
			}
		});

		app.post("/users", async (req, res) => {
			const email = req.body.email;
			const userExists = await usersCollection.findOne({ email });
			if (userExists) {
				return res
					.status(200)
					.send({ message: "User Already exists", inserted: false });
			}
			const user = req.body;
			const result = await usersCollection.insertOne(user);
			res.send(result);
		});
		// app.get("/users/:email/role", async (req, res) => {
		// 	const { email } = req.params;

		// 	try {
		// 		const user = await usersCollection.findOne({ email });
		// 		if (!user) {
		// 			return res.status(404).json({ message: "User not found" });
		// 		}
		// 		res.json({ role: user.role }); // Assuming 'role' is a field in the user document
		// 	} catch (err) {
		// 		res.status(500).json({ message: "Error fetching user role" });
		// 	}
		// });
		  
		app.patch("/users/:id/make-admin", async (req, res) => {
			const userId = req.params.id;

			try {
				const query = { _id: new ObjectId(userId) };

				const updateDoc = {
					$set: {
						role: "admin",
					},
				};

				const result = await usersCollection.updateOne(query, updateDoc);

				if (result.matchedCount === 0) {
					return res.status(404).json({ message: "User not found." });
				}

				if (result.modifiedCount === 0) {
					return res.status(200).json({
						message: "User is already an admin or no changes were made.",
					});
				}

				res
					.status(200)
					.json({ message: "User role updated to admin successfully." });
			} catch (error) {
				console.error("Error making user admin:", error);

				if (
					error.name === "BSONTypeError" ||
					error.message.includes("invalid ObjectId")
				) {
					return res.status(400).json({ message: "Invalid user ID format." });
				}

				res
					.status(500)
					.json({ message: "Internal server error during role update." });
			}
		});
		app.get("/articles/admin", async (req, res) => {
			const { status, publisher, tags, search } = req.query;

			try {
				// Ensure the status filter defaults to "approved" if not provided
				const query = {};
				if (status) {
					query.status = status; // Filter by status if provided
				} else {
					query.status = "approved"; // Default to only approved articles
				}

				// If publisher is provided, filter by publisherId
				if (publisher) {
					query.publisherId = publisher;
				}

				// If tags are provided, filter by tags
				if (tags) {
					query.tags = { $in: tags.split(",") }; // Split comma-separated tags
				}

				// If a search term is provided, filter by title (case-insensitive)
				if (search) {
					query.title = { $regex: search, $options: "i" };
				}
				
				// Fetch articles from the database
				const articles = await articlesCollection.find(query).toArray();
				res.json(articles);
			} catch (err) {
				console.error("Error fetching articles:", err);
				res.status(500).json({ message: "Error fetching articles" });
			}
		});

		app.get("/articles", async (req, res) => {
			const { isPremium, status, publisher, tags, search } = req.query;

			try {
				const query = {};

				// If isPremium is passed as true, filter articles to only fetch premium articles
				if (isPremium === "true") {
					query.isPremium = true;
				}

				if (status) {
					query.status = status; // Filter by status (e.g., approved)
				}

				if (publisher) {
					query.publisherId = publisher; // Filter by publisherId
				}

				if (tags) {
					query.tags = { $in: tags.split(",") }; // Filter by tags
				}

				if (search) {
					query.title = { $regex: search, $options: "i" }; // Case-insensitive search
				}

				// Fetch articles from the database based on the filters
				const articles = await articlesCollection.find(query).toArray();
				res.json(articles);
			} catch (err) {
				res.status(500).json({ message: "Error fetching articles" });
			}
		});
		  
		app.get("/articles/:id", async (req, res) => {
			const { id } = req.params;
			try {
				const article = await articlesCollection.findOne({
					_id: new ObjectId(id),
				});

				if (article) {
					res.json(article);
				} else {
					res.status(404).json({ message: "Article not found" });
				}
			} catch (err) {
				console.error("Error fetching article:", err);
				res.status(500).json({ message: "Error fetching article details" });
			}
		});

		app.post("/articles", async (req, res) => {
			const {
				authorName,
				authorImage,
				authorEmail,
				publisher,
				title,
				publisherId,
				imageUrl,
				tags,
				description,
				createdAt,
				status,
			} = req.body;

			try {
				const newArticle = {
					authorName,
					authorImage,
					authorEmail,
					publisher,
					title,
					publisherId,
					imageUrl,
					tags,
					description,
					createdAt,
					status: "pending", // Set initial status to pending
				};

				// Insert the article into the database
				const result = await articlesCollection.insertOne(newArticle);

				// Check if the insertion was successful
				if (result.acknowledged) {
					// Use result.insertedId instead of result.ops[0]
					const insertedArticle = { ...newArticle, _id: result.insertedId };

					res.status(201).json({
						message: "Article submitted successfully",
						article: insertedArticle, // Send the article with the new insertedId
					});
				} else {
					res.status(400).json({ message: "Failed to submit article" });
				}
			} catch (error) {
				console.error("Error submitting article:", error);
				res.status(500).json({ message: "Failed to submit article" });
			}
		});

		app.get("/articles/slid/top-viewed", async (req, res) => {
			try {
				// Fetch the top 3 most viewed articles, sorted by viewCount in descending order
				const topArticles = await articlesCollection
					.find({}) // Find all articles
					.sort({ viewCount: -1 }) // Sort by viewCount in descending order
					.limit(3) // Limit to top 3 articles
					.toArray(); // Convert to an array

				if (topArticles.length === 0) {
					return res
						.status(404)
						.json({ message: "No top viewed articles found." });
				}

				res.json(topArticles); // Return the top articles
			} catch (error) {
				console.error("Error fetching top articles:", error); // Log any errors
				res.status(500).json({ message: "Error fetching top articles" }); // Return error message
			}
		});
		
		

		app.put("/articles/:id/approve", async (req, res) => {
			const { id } = req.params;
			try {
				const result = await articlesCollection.updateOne(
					{ _id: new ObjectId(id) },
					{ $set: { status: "approved" } }
				);
				if (result.modifiedCount > 0) {
					res.json({ message: "Article approved" });
				} else {
					res.status(404).json({ message: "Article not found" });
				}
			} catch (err) {
				res.status(500).json({ message: "Error updating article" });
			}
		});

		app.put("/articles/:id/decline", async (req, res) => {
			const { id } = req.params;
			const { reason } = req.body;
			try {
				const result = await articlesCollection.updateOne(
					{ _id: new ObjectId(id) },
					{ $set: { status: "declined", declineReason: reason } }
				);
				if (result.modifiedCount > 0) {
					res.json({ message: "Article declined" });
				} else {
					res.status(404).json({ message: "Article not found" });
				}
			} catch (err) {
				res.status(500).json({ message: "Error updating article" });
			}
		});

		app.put("/articles/:id/make-premium", async (req, res) => {
			const { id } = req.params;
			try {
				const result = await articlesCollection.updateOne(
					{ _id: new ObjectId(id) },
					{ $set: { isPremium: true } }
				);
				if (result.modifiedCount > 0) {
					res.json({ message: "Article marked as premium" });
				} else {
					res.status(404).json({ message: "Article not found" });
				}
			} catch (err) {
				res.status(500).json({ message: "Error updating article" });
			}
		});

		// Increase view count when the article details page is visited
		app.put("/articles/:id/increase-view", async (req, res) => {
			const { id } = req.params;
			try {
				const result = await articlesCollection.updateOne(
					{ _id: new ObjectId(id) },
					{ $inc: { viewCount: 1 } } // Increment view count by 1
				);

				if (result.modifiedCount > 0) {
					res.json({ message: "View count updated" });
				} else {
					res.status(404).json({ message: "Article not found" });
				}
			} catch (err) {
				res.status(500).json({ message: "Error updating view count" });
			}
		});

		app.post("/create-payment-intent", async (req, res) => {
			const amountInCents = req.body.amountInCents;
			try {
				const paymentIntent = await stripe.paymentIntents.create({
					amount: amountInCents, // Amount in cents
					currency: "usd",
					payment_method_types: ["card"],
				});

				res.json({ clientSecret: paymentIntent.client_secret });
			} catch (error) {
				res.status(500).json({ error: error.message });
			}
		});
		// Send a ping to confirm a successful connection
		await client.db("admin").command({ ping: 1 });
		console.log(
			"Pinged your deployment. You successfully connected to MongoDB!"
		);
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
