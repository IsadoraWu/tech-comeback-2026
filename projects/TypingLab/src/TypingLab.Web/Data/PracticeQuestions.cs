namespace TypingLab.Web.Data;

internal static class PracticeQuestions
{
    public static readonly Question[] Initial =
    [
        Create(1, Difficulty.Beginner, "今天老師說：Typing 123，請慢慢練習。"),
        Create(2, Difficulty.Beginner, "明天早上見，請記得帶鉛筆。"),
        Create(3, Difficulty.Intermediate, "放學後，我和同學一起走到圖書館。我們坐在靠窗的位置，專心閱讀自己喜歡的書。"),
        Create(4, Difficulty.Intermediate, "今天的天氣很好，我們沿著河邊慢慢散步。一路上看見白鷺鷥，也聽見風吹過樹葉的聲音。"),
        Create(5, Difficulty.Advanced, "星期六的早晨，爸爸帶我到市場買菜。攤販親切地介紹當季的蔬果，我挑了幾顆紅番茄和一袋青菜。回家的路上，我們順道到麵包店買吐司，打算明天一起做一頓簡單又好吃的早餐。"),
        Create(6, Difficulty.Advanced, "傍晚的公園十分熱鬧，有人在草地上練習跳舞，也有人牽著小狗散步。我坐在長椅上翻開筆記本，記下今天遇到的幾件有趣的事。等到路燈亮起，我才慢慢收拾東西，沿著熟悉的小路回家。")
    ];

    private static Question Create(int id, Difficulty difficulty, string text) => new()
    {
        Id = new Guid($"fb96d5c6-3dc1-40b6-b58c-{id:D12}"),
        Mode = PracticeMode.Passage,
        Difficulty = difficulty,
        Text = text
    };
}
