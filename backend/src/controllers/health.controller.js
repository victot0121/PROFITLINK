const getHealth = (req,res) =>{
    res.status(200).json({
        success: true,
        message: "ProfitLink API is running successfully",
        application: "profitlink",
        environment: process.env.NODE_ENV,
        timestamp: new Date().toISOString(),
    })
}

export {getHealth}