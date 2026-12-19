const db = require("./database");

module.exports = function (app, io, requireLogin) {

    app.post("/typing", requireLogin, (req, res) => {

        try {

            const senderId = req.currentUser.id;
            const receiverId = Number(req.body.receiverId);
            const typing = req.body.typing === true;

            if (
                !Number.isSafeInteger(receiverId) ||
                receiverId <= 0 ||
                receiverId === senderId
            ) {
                return res.status(400).json({
                    message: "مستخدم غير صالح"
                });
            }

            const receiver = db.prepare(`
                SELECT id FROM users WHERE id = ?
            `).get(receiverId);

            if (!receiver) {
                return res.status(404).json({
                    message: "المستخدم غير موجود"
                });
            }

            io.to("user-" + receiverId).emit(
                "private-typing",
                {
                    senderId,
                    typing
                }
            );

            res.json({ success: true });

        } catch (error) {

            console.error("Typing Error:", error);

            res.status(500).json({
                message: "حدث خطأ"
            });
        }
    });

    console.log("Typing System Ready");
};