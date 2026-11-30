var builder = WebApplication.CreateBuilder(args);
var api = builder.Configuration["Api:BaseUrl"] ?? "http://localhost:5187/";
builder.Services.AddHttpClient("HabitsApi", client =>
{
    client.BaseAddress = new Uri(api, UriKind.Absolute);
    client.Timeout = TimeSpan.FromSeconds(10);
});
var app = builder.Build();
app.UseDefaultFiles();
app.UseStaticFiles();
app.MapMethods("/api/{**resource}", ["GET", "POST", "PUT", "DELETE"], async (
    HttpContext context, string resource, IHttpClientFactory clients) =>
{
    if (resource.Split('/')[0] is not ("habits" or "auth"))
        return Results.NotFound();

    // The destination origin is fixed by server configuration.
    using var request = new HttpRequestMessage(new HttpMethod(context.Request.Method),
        "api/" + string.Join("/", resource.Split('/').Select(Uri.EscapeDataString)));
    if (context.Request.Headers.TryGetValue("Authorization", out var authorization))
        request.Headers.TryAddWithoutValidation("Authorization", authorization.ToArray());
    if (context.Request.ContentType is { } contentType)
    {
        request.Content = new StreamContent(context.Request.Body);
        request.Content.Headers.TryAddWithoutValidation("Content-Type", contentType);
    }

    try
    {
        using var client = clients.CreateClient("HabitsApi");
        using var response = await client.SendAsync(request, context.RequestAborted);
        if (response.Headers.Location is { } location)
            context.Response.Headers.Location = location.ToString();
        var body = await response.Content.ReadAsByteArrayAsync(context.RequestAborted);
        return new ApiResponse((int)response.StatusCode, response.Content.Headers.ContentType?.ToString(), body);
    }
    catch (Exception error) when (error is HttpRequestException or TaskCanceledException &&
        !context.RequestAborted.IsCancellationRequested)
    {
        return Results.Problem(statusCode: 503,
            detail: "The habit API is unavailable. Start it and try again.");
    }
});
app.Run();

file sealed record ApiResponse(int Status, string? ContentType, byte[] Body) : IResult
{
    public async Task ExecuteAsync(HttpContext context)
    {
        context.Response.StatusCode = Status;
        context.Response.ContentType = ContentType;
        if (Body.Length != 0)
            await context.Response.Body.WriteAsync(Body, context.RequestAborted);
    }
}
